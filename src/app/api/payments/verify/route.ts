import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyEnrollmentWithFlutterwave } from "@/lib/payment-utils";

function reqEnv(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const tx_ref =
      url.searchParams.get("tx_ref") || url.searchParams.get("ref");
    const idParam = url.searchParams.get("id");

    const FLW_SK = reqEnv("FLUTTERWAVE_SECRET_KEY");
    const SUPABASE_URL = reqEnv("NEXT_PUBLIC_SUPABASE_URL");
    const SERVICE = reqEnv("SUPABASE_SERVICE_ROLE_KEY");
    const admin = createClient(SUPABASE_URL, SERVICE);

    let enrollmentId = 0;
    if (idParam) {
      enrollmentId = Number(idParam);
    } else if (tx_ref) {
      // 1. Try immutable payment_attempts lookup first
      const { data: attempt } = await admin
        .from("payment_attempts")
        .select("enrollment_id")
        .eq("tx_ref", tx_ref)
        .maybeSingle();
      if (attempt?.enrollment_id) {
        enrollmentId = Number(attempt.enrollment_id);
      } else {
        // 2. Fallback to standard tx_ref format
        const m = /^(?:se|er|draft|renew-onetime|renew)-(\d+)(?:-|$)/.exec(tx_ref);
        if (m) enrollmentId = Number(m[1]);
      }
    }

    if (!enrollmentId || Number.isNaN(enrollmentId)) {
      return NextResponse.json(
        { ok: false, error: "missing_or_invalid_id" },
        { status: 400 }
      );
    }

    const result = await verifyEnrollmentWithFlutterwave(
      admin,
      FLW_SK,
      enrollmentId,
      tx_ref
    );

    if (!result.ok) {
      const isNotFound = result.error === "not_found";
      const isPending = result.error === "payment_validation_failed";
      const isClientErr =
        isPending ||
        result.error === "amount_or_currency_mismatch" ||
        result.error === "transaction_already_used" ||
        result.error === "invalid_amount" ||
        result.error === "incomplete_payment_data";

      return NextResponse.json(
        {
          ok: false,
          pending: isPending,
          error: result.error || "payment_validation_failed",
          details: isPending
            ? "Payment has not settled with Flutterwave yet. Bank transfers can take 15–90 seconds to confirm."
            : undefined,
        },
        { status: isNotFound ? 404 : isClientErr ? 400 : 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      status: "paid",
      id: enrollmentId,
      already_paid: Boolean(result.alreadyPaid),
      message: "Payment verified and status updated successfully",
    });
  } catch (e: any) {
    console.error("Payment verify error:", e?.message || e);
    return NextResponse.json(
      { ok: false, error: "server_error" },
      { status: 500 }
    );
  }
}
