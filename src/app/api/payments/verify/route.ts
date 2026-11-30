import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  finalizePayment,
  constructRichMeta,
  verifyFlutterwaveTransactionById,
} from "@/lib/payment-utils";

function reqEnv(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

// Helper to list recent successful transactions by email
async function findTransactionByEmail(secret: string, email: string) {
  const url = `https://api.flutterwave.com/v3/transactions?customer_email=${encodeURIComponent(
    email
  )}&status=successful&limit=10`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${secret}` },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const json = await res.json().catch(() => ({}));
  return Array.isArray(json.data) ? json.data : [];
}

async function verifyWithFlutterwaveByRef(secret: string, tx_ref: string) {
  const res = await fetch(
    `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(
      tx_ref
    )}`,
    {
      headers: { Authorization: `Bearer ${secret}` },
      cache: "no-store",
    }
  );
  if (!res.ok) return null;
  const json = await res.json().catch(() => ({}));
  if (json?.status !== "success" || !json?.data) return null;
  return json.data;
}

function candidateMatchesEnrollment(candidate: any, enrollmentId: number): boolean {
  const ref = String(candidate?.tx_ref || "");
  const m = /^(?:se|er|draft|renew)-(\d+)(?:-|$)/.exec(ref);
  if (m && Number(m[1]) === enrollmentId) return true;

  const metaId =
    candidate?.meta?.enrollment_id ?? candidate?.meta?.success_enroll_id;
  if (metaId !== undefined && Number(metaId) === enrollmentId) return true;

  return false;
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const tx_ref =
      url.searchParams.get("tx_ref") || url.searchParams.get("ref");
    const idParam = url.searchParams.get("id");

    let enrollmentId = 0;
    if (idParam) {
      enrollmentId = Number(idParam);
    } else if (tx_ref) {
      const m = /^(?:se|er|draft|renew)-(\d+)(?:-|$)/.exec(tx_ref);
      if (m) enrollmentId = Number(m[1]);
    }

    if (!enrollmentId || Number.isNaN(enrollmentId)) {
      return NextResponse.json(
        { ok: false, error: "missing_or_invalid_id" },
        { status: 400 }
      );
    }

    const FLW_SK = reqEnv("FLUTTERWAVE_SECRET_KEY");
    const SUPABASE_URL = reqEnv("NEXT_PUBLIC_SUPABASE_URL");
    const SERVICE = reqEnv("SUPABASE_SERVICE_ROLE_KEY");
    const admin = createClient(SUPABASE_URL, SERVICE);

    const { data: row } = await admin
      .from("enrollments")
      .select("id, program_id, skill_id, status, payment_status, user_email, tx_ref, transaction_id")
      .eq("id", enrollmentId)
      .maybeSingle();

    if (!row) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404 }
      );
    }
    const isRenewal = Boolean(tx_ref?.startsWith("renew-"));
    if (
      !isRenewal &&
      ((row as any).status === "paid" ||
        (row as any).status === "active" ||
        (row as any).payment_status === "paid")
    ) {
      return NextResponse.json({ ok: true, status: "paid", id: enrollmentId });
    }

    // 1. Verify with Flutterwave by reference (preferring stored tx_ref or matching query tx_ref)
    let data: any = null;
    const refToVerify = tx_ref || (row as any).tx_ref;
    if (refToVerify) {
      const candidate = await verifyWithFlutterwaveByRef(FLW_SK, refToVerify);
      if (
        candidate &&
        candidate.status === "successful" &&
        candidateMatchesEnrollment(candidate, enrollmentId)
      ) {
        data = candidate;
      }
    }

    // 2. Scoped Fallback: only match a successful transaction for this email that explicitly belongs to this enrollmentId
    if ((!data || data.status !== "successful") && (row as any).user_email) {
      const candidates = await findTransactionByEmail(
        FLW_SK,
        (row as any).user_email
      );

      for (const candidate of candidates) {
        if (candidate?.status !== "successful" || !candidate?.id) continue;
        if (!candidateMatchesEnrollment(candidate, enrollmentId)) continue;

        // Confirm this transaction ID hasn't already been used on another enrollment
        const { data: alreadyUsed } = await admin
          .from("enrollments")
          .select("id")
          .eq("transaction_id", String(candidate.id))
          .neq("id", enrollmentId)
          .maybeSingle();
        if (alreadyUsed) continue;

        const verified = await verifyFlutterwaveTransactionById(
          FLW_SK,
          candidate.id
        );
        if (
          verified &&
          verified.status === "successful" &&
          candidateMatchesEnrollment(verified, enrollmentId)
        ) {
          data = verified;
          break;
        }
      }
    }

    if (!data || data.status !== "successful") {
      return NextResponse.json(
        {
          ok: false,
          error: "payment_validation_failed",
          details:
            "No verified successful Flutterwave transaction was found for this enrollment.",
        },
        { status: 400 }
      );
    }

    if (!data.id || !data.tx_ref) {
      return NextResponse.json(
        {
          ok: false,
          error: "incomplete_payment_data",
          details: "Transaction lacks critical reference data.",
        },
        { status: 400 }
      );
    }

    const amount = Number(data.amount || 0);
    const currency = String(data.currency || "NGN");
    const richMeta = constructRichMeta(data);

    // finalizePayment enforces replay protection + authoritative pricing_plans/program_plans check
    const { ok: finalOk, error: finalErr } = await finalizePayment(admin, {
      enrollmentId,
      amount,
      currency,
      transactionId: String(data.id),
      flwRef: data.flw_ref,
      txRef: data.tx_ref,
      richMeta,
    });

    if (!finalOk) {
      const isClientErr =
        finalErr === "amount_or_currency_mismatch" ||
        finalErr === "transaction_already_used" ||
        finalErr === "invalid_amount";
      console.error("Payment finalization failed:", finalErr);
      return NextResponse.json(
        { ok: false, error: finalErr || "update_failed" },
        { status: isClientErr ? 400 : 500 }
      );
    }

    console.log(
      `✅ Enrollment #${enrollmentId} verified and updated to PAID via shared utility`
    );
    return NextResponse.json({
      ok: true,
      status: "paid",
      id: enrollmentId,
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
