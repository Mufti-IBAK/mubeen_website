import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  finalizePayment,
  constructRichMeta,
  safeEqual,
  verifyFlutterwaveTransactionById,
  logPaymentEvent,
} from "@/lib/payment-utils";

function env(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

export async function POST(req: NextRequest) {
  try {
    const SUPABASE_URL = env("NEXT_PUBLIC_SUPABASE_URL");
    const SERVICE = env("SUPABASE_SERVICE_ROLE_KEY");
    const admin = createClient(SUPABASE_URL, SERVICE);

    const sig = req.headers.get("verif-hash") || "";
    const secret =
      process.env.FLUTTERWAVE_WEBHOOK_SECRET ||
      process.env.FLUTTERWAVE_SECRET_HASH ||
      process.env.FLW_SECRET_HASH ||
      "";
    if (!secret || !safeEqual(sig, secret)) {
      await logPaymentEvent(admin, {
        event_type: "webhook_received",
        status: "rejected_signature",
        reason: !secret ? "webhook_secret_not_configured" : "invalid_verif_hash",
      });
      return NextResponse.json({ ok: false }, { status: 403 });
    }

    const payload = await req.json().catch(() => ({}));
    const rawData = payload?.data || {};
    const txId = rawData?.id;
    const rawTxRef = String(rawData?.tx_ref || "");

    await logPaymentEvent(admin, {
      event_type: "webhook_received",
      tx_ref: rawTxRef || null,
      transaction_id: txId ? String(txId) : null,
      amount: rawData?.amount ? Number(rawData.amount) : null,
      currency: rawData?.currency ? String(rawData.currency) : null,
      status: String(rawData?.status || payload?.event || "received"),
      raw_meta: { event: payload?.event || null },
    });

    if (!txId || !rawTxRef) {
      return NextResponse.json(
        { ok: false, error: "incomplete_webhook_payload" },
        { status: 400 }
      );
    }

    // Always re-verify the transaction directly with Flutterwave's API
    const FLW_SK = env("FLUTTERWAVE_SECRET_KEY");
    const verified = await verifyFlutterwaveTransactionById(FLW_SK, txId);
    if (!verified || verified.status !== "successful") {
      return NextResponse.json(
        { ok: false, error: "verification_failed" },
        { status: 400 }
      );
    }

    const tx_ref = String(verified.tx_ref || "");
    if (tx_ref !== rawTxRef) {
      return NextResponse.json(
        { ok: false, error: "tx_ref_mismatch" },
        { status: 400 }
      );
    }

    const amount = Number(verified.amount || 0);
    const currency = String(verified.currency || "NGN");

    // Resolve enrollmentId: payment_attempts first -> tx_ref regex -> Flutterwave meta
    let enrollmentId = 0;
    const { data: attempt } = await admin
      .from("payment_attempts")
      .select("enrollment_id")
      .eq("tx_ref", tx_ref)
      .maybeSingle();

    if (attempt?.enrollment_id) {
      enrollmentId = Number(attempt.enrollment_id);
    } else {
      const m = /^(?:se|er|draft|renew-onetime|renew)-(\d+)(?:-|$)/.exec(tx_ref);
      if (m) {
        enrollmentId = Number(m[1]);
      } else if (verified?.meta?.enrollment_id || verified?.meta?.success_enroll_id) {
        enrollmentId = Number(
          verified.meta.enrollment_id || verified.meta.success_enroll_id
        );
      }
    }

    if (!enrollmentId || Number.isNaN(enrollmentId)) {
      return NextResponse.json(
        { ok: false, error: "invalid_ref" },
        { status: 400 }
      );
    }

    const { data: row } = await admin
      .from("enrollments")
      .select("id, program_id, status, payment_status, transaction_id")
      .eq("id", enrollmentId)
      .maybeSingle();

    if (!row) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404 }
      );
    }

    const isRenewal = tx_ref.startsWith("renew-");
    if (
      (row as any).transaction_id === String(verified.id) ||
      (!isRenewal &&
        ((row as any).status === "paid" ||
          (row as any).status === "active" ||
          (row as any).payment_status === "paid"))
    ) {
      return NextResponse.json({ ok: true, status: "paid", id: enrollmentId });
    }

    const richMeta = constructRichMeta(verified);

    const { ok: finalOk, error: finalErr } = await finalizePayment(admin, {
      enrollmentId,
      amount,
      currency,
      transactionId: String(verified.id),
      flwRef: verified.flw_ref,
      txRef: tx_ref,
      richMeta,
    });

    if (!finalOk) {
      const clientError =
        finalErr === "amount_or_currency_mismatch" ||
        finalErr === "transaction_already_used" ||
        finalErr === "invalid_amount";
      console.error("Webhook finalization error:", finalErr);
      return NextResponse.json(
        { ok: false, error: finalErr },
        { status: clientError ? 400 : 500 }
      );
    }

    console.log(
      `✅ Webhook: Enrollment #${enrollmentId} re-verified with Flutterwave and activated`
    );
    return NextResponse.json({ ok: true, status: "paid", id: enrollmentId });
  } catch (e: any) {
    console.error("Flutterwave webhook error:", e?.message || e);
    return NextResponse.json(
      { ok: false, error: "server_error" },
      { status: 500 }
    );
  }
}
