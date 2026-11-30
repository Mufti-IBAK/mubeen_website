import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  safeEqual,
  verifyEnrollmentWithFlutterwave,
} from "@/lib/payment-utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function reqEnv(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

/**
 * Automated background reconciliation endpoint (invoked by Vercel Cron or external scheduler).
 * Verifies all pending/unpaid enrollments with recent payment_attempts (last 48 hours)
 * against Flutterwave so mobile bank-transfer users who close Chrome or miss webhooks
 * are still activated automatically.
 */
export async function GET(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET || "";
    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";

    if (!cronSecret || !safeEqual(bearer, cronSecret)) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }

    const FLW_SK = reqEnv("FLUTTERWAVE_SECRET_KEY");
    const SUPABASE_URL = reqEnv("NEXT_PUBLIC_SUPABASE_URL");
    const SERVICE =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    const admin = createClient(SUPABASE_URL, SERVICE!);

    const cutoffIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();

    // Find distinct enrollment_ids with initiated payment_attempts in the last 48h
    const { data: recentAttempts } = await admin
      .from("payment_attempts")
      .select("enrollment_id")
      .eq("status", "initiated")
      .gte("created_at", cutoffIso)
      .order("created_at", { ascending: false })
      .limit(100);

    // Also include recent unpaid/pending enrollments directly
    const { data: recentEnrollments } = await admin
      .from("enrollments")
      .select("id")
      .eq("payment_status", "unpaid")
      .neq("status", "cancelled")
      .gte("created_at", cutoffIso)
      .order("created_at", { ascending: false })
      .limit(50);

    const enrollmentIds = Array.from(
      new Set<number>([
        ...(recentAttempts || []).map((a: any) => Number(a.enrollment_id)),
        ...(recentEnrollments || []).map((e: any) => Number(e.id)),
      ])
    ).filter((id) => Number.isFinite(id) && id > 0);

    let verified = 0;
    let alreadyPaid = 0;
    let stillPending = 0;
    const verifiedIds: number[] = [];

    for (const enrollmentId of enrollmentIds) {
      const result = await verifyEnrollmentWithFlutterwave(
        admin,
        FLW_SK,
        enrollmentId
      );
      if (result.ok && result.verified) {
        verified++;
        verifiedIds.push(enrollmentId);
      } else if (result.ok && result.alreadyPaid) {
        alreadyPaid++;
      } else {
        stillPending++;
      }
    }

    return NextResponse.json({
      ok: true,
      checked: enrollmentIds.length,
      verified,
      already_paid: alreadyPaid,
      still_pending: stillPending,
      verified_ids: verifiedIds,
      ran_at: new Date().toISOString(),
    });
  } catch (e: any) {
    console.error("Cron reconcile-payments error:", e?.message || e);
    return NextResponse.json(
      { ok: false, error: e?.message || "server_error" },
      { status: 500 }
    );
  }
}
