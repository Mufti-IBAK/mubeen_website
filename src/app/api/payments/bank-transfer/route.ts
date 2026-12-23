import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { logPaymentEvent } from "@/lib/payment-utils";
import {
  normalizeSubscriptionType,
  resolveAuthoritativePlan,
} from "@/lib/subscription-utils";

function required(name: string, v: string | null | undefined): string {
  if (!v) throw new Error(`Missing ${name}`);
  return v;
}

function parseExpiration(raw: unknown): string {
  const fallback = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  if (!raw || typeof raw !== "string") return fallback;
  // Flutterwave often returns "YYYY-MM-DD HH:mm:ss" in UTC
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T") + "Z";
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
    return fallback;
  }
  return parsed.toISOString();
}

async function resolveAuthUser(req: NextRequest, url: string, anon: string) {
  let user_id: string | null = null;
  let sessionEmail: string | null = null;

  const authHeader =
    req.headers.get("authorization") || req.headers.get("Authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const jwt = authHeader.slice(7).trim();
    if (jwt) {
      const authClient = createClient(url, anon);
      const { data } = await authClient.auth.getUser(jwt);
      user_id = data.user?.id ?? null;
      sessionEmail = data.user?.email ?? null;
    }
  }

  if (!user_id) {
    try {
      const cookieStore = await cookies();
      const s = createServerClient(url, anon, {
        cookies: {
          getAll: () => cookieStore.getAll(),
          setAll: () => undefined as any,
        },
      });
      const { data } = await s.auth.getUser();
      user_id = data.user?.id ?? null;
      sessionEmail = data.user?.email ?? null;
    } catch {}
  }

  return { user_id, sessionEmail };
}

/**
 * GET /api/payments/bank-transfer?enrollment_id=123
 * Restores an active, non-expired virtual account from the DB if Chrome reloaded.
 */
export async function GET(req: NextRequest) {
  try {
    const enrollmentId = Number(req.nextUrl.searchParams.get("enrollment_id") || 0);
    const isRenewal = req.nextUrl.searchParams.get("is_renewal") === "true";
    if (!enrollmentId || Number.isNaN(enrollmentId)) {
      return NextResponse.json({ ok: false, error: "invalid_enrollment_id" }, { status: 400 });
    }

    const url = required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
    const anon = required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    const service = required("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY);
    const admin = createClient(url, service);
    const { user_id } = await resolveAuthUser(req, url, anon);

    const { data: enrollment } = await admin
      .from("enrollments")
      .select("id, user_id, status, payment_status")
      .eq("id", enrollmentId)
      .maybeSingle();

    if (!enrollment) {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    if (enrollment.user_id && user_id && enrollment.user_id !== user_id) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }
    if (!isRenewal && (enrollment.payment_status === "paid" || enrollment.status === "active")) {
      return NextResponse.json({ ok: true, already_paid: true, enrollment_id: enrollmentId });
    }

    const minValidIso = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    const { data: activeAttempt } = await admin
      .from("payment_attempts")
      .select("tx_ref, transfer_account, transfer_bank, transfer_amount, currency, transfer_reference, transfer_note, transfer_expires_at")
      .eq("enrollment_id", enrollmentId)
      .eq("status", "initiated")
      .not("transfer_account", "is", null)
      .gt("transfer_expires_at", minValidIso)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!activeAttempt) {
      return NextResponse.json({ ok: true, active: false });
    }

    return NextResponse.json({
      ok: true,
      active: true,
      enrollment_id: enrollmentId,
      tx_ref: activeAttempt.tx_ref,
      transfer: {
        account_number: activeAttempt.transfer_account,
        bank_name: activeAttempt.transfer_bank,
        amount: Number(activeAttempt.transfer_amount || 0),
        currency: activeAttempt.currency || "NGN",
        reference: activeAttempt.transfer_reference || "",
        note: activeAttempt.transfer_note || "",
        expires_at: activeAttempt.transfer_expires_at,
      },
    });
  } catch (e: any) {
    console.error("GET bank-transfer error:", e?.message || e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}

/**
 * POST /api/payments/bank-transfer
 * Generates (or reuses an active non-expired) Flutterwave virtual bank account
 * right inside the app so mobile Chrome reloads never break the transfer screen.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const full_name = String(body.full_name || "").trim();
    let email = String(body.email || "").trim();
    const kind = String(body.kind || "program") as "program" | "skill" | "donation" | "other";

    if (!["program", "skill", "donation", "other"].includes(kind)) {
      return NextResponse.json({ ok: false, error: "invalid_payment_kind" }, { status: 400 });
    }

    const url = required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
    const anon = required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    const service = required("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY);
    const FLW_SK = required("FLUTTERWAVE_SECRET_KEY", process.env.FLUTTERWAVE_SECRET_KEY);
    const admin = createClient(url, service);

    const { user_id, sessionEmail } = await resolveAuthUser(req, url, anon);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email) && sessionEmail) email = sessionEmail;
    if (!emailRegex.test(email)) {
      return NextResponse.json({ ok: false, error: "A valid email address is required." }, { status: 400 });
    }

    let amount = Number(body.amount ?? 0);
    let currency = String(body.currency || "NGN").toUpperCase();
    const program_id = body.program_id ? Number(body.program_id) : null;
    const skill_id = body.skill_id ? Number(body.skill_id) : null;
    const description = body.description ? String(body.description) : null;
    const incomingId = body.enrollment_id ? Number(body.enrollment_id) : null;
    const isRenewal = Boolean(body.is_renewal);
    const requestedPlanId = body.plan_id ? Number(body.plan_id) : null;
    const requestedSubType = body.subscription_type
      ? normalizeSubscriptionType(String(body.subscription_type))
      : null;
    let resolvedPlanId: number | null = requestedPlanId;
    let resolvedSubType: string | null = requestedSubType;
    const resolvedEntityId = kind === "program" ? program_id : kind === "skill" ? skill_id : null;

    // Authoritative server-side price lookup (safe for dual recurring + one-time plans)
    if ((kind === "program" || kind === "skill") && resolvedEntityId) {
      const plan = await resolveAuthoritativePlan(admin, {
        entityType: kind,
        entityId: resolvedEntityId,
        planId: requestedPlanId,
        subscriptionType: requestedSubType,
      });

      if (plan) {
        if (plan.subscription_type === "free" || plan.price === 0) {
          return NextResponse.json(
            {
              ok: false,
              error: "program_is_free",
              message: "This program is free — no payment is required.",
            },
            { status: 400 }
          );
        }
        amount = plan.price;
        currency = plan.currency;
        resolvedPlanId = plan.id;
        resolvedSubType = plan.subscription_type;
      }
    }

    if (currency !== "NGN") {
      return NextResponse.json(
        {
          ok: false,
          error: "bank_transfer_ngn_only",
          message: "Direct bank transfer is only available for NGN payments. Please use Card / Flutterwave Checkout.",
        },
        { status: 400 }
      );
    }

    // Resolve or create enrollment row idempotently
    let enrollmentId: number;
    if (incomingId && !Number.isNaN(incomingId) && incomingId > 0) {
      const { data: existing } = await admin
        .from("enrollments")
        .select("id, user_id, status, payment_status, amount, currency")
        .eq("id", incomingId)
        .maybeSingle();

      if (!existing) {
        return NextResponse.json({ ok: false, error: "enrollment_not_found" }, { status: 404 });
      }
      if (!isRenewal && (existing.payment_status === "paid" || existing.status === "active")) {
        return NextResponse.json({ ok: true, already_paid: true, enrollment_id: incomingId });
      }
      if (existing.user_id && user_id && existing.user_id !== user_id) {
        return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
      }
      if ((!Number.isFinite(amount) || amount <= 0) && Number(existing.amount) > 0) {
        amount = Number(existing.amount);
      }
      if (!isRenewal && (resolvedPlanId || resolvedSubType)) {
        const upd: Record<string, unknown> = { amount, currency };
        if (resolvedPlanId) upd.plan_id = resolvedPlanId;
        if (resolvedSubType) upd.subscription_type = resolvedSubType;
        await admin
          .from("enrollments")
          .update(upd)
          .eq("id", incomingId)
          .neq("payment_status", "paid");
      }
      enrollmentId = incomingId;
    } else {
      let reusedId: number | null = null;
      if ((kind === "program" || kind === "skill") && resolvedEntityId) {
        let reuseQuery = admin
          .from("enrollments")
          .select("id")
          .eq("status", "pending")
          .eq("payment_status", "unpaid")
          .order("created_at", { ascending: false })
          .limit(1);

        if (kind === "program") reuseQuery = reuseQuery.eq("program_id", resolvedEntityId);
        else reuseQuery = reuseQuery.eq("skill_id", resolvedEntityId);

        if (user_id) reuseQuery = reuseQuery.eq("user_id", user_id);
        else reuseQuery = reuseQuery.ilike("user_email", email);

        const { data: existingPending } = await reuseQuery.maybeSingle();
        if (existingPending?.id) reusedId = Number(existingPending.id);
      }

      if (reusedId) {
        enrollmentId = reusedId;
      } else {
        if (!Number.isFinite(amount) || amount <= 0) {
          return NextResponse.json({ ok: false, error: "invalid_amount" }, { status: 400 });
        }
        const { data: inserted, error: insErr } = await admin
          .from("enrollments")
          .insert({
            user_id,
            user_name: full_name || email,
            user_email: email,
            type: kind,
            program_id,
            skill_id,
            amount,
            currency,
            description,
            status: "pending",
            payment_status: "unpaid",
            tx_ref: `er-temp-${Date.now()}`,
          })
          .select("id")
          .single();

        if (insErr || !inserted) {
          return NextResponse.json({ ok: false, error: insErr?.message || "insert_failed" }, { status: 500 });
        }
        enrollmentId = Number(inserted.id);
      }
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ ok: false, error: "invalid_amount" }, { status: 400 });
    }

    // Check for an existing still-valid virtual account for this enrollment & amount
    const minValidIso = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    const { data: existingAttempt } = await admin
      .from("payment_attempts")
      .select("tx_ref, transfer_account, transfer_bank, transfer_amount, currency, transfer_reference, transfer_note, transfer_expires_at")
      .eq("enrollment_id", enrollmentId)
      .eq("status", "initiated")
      .eq("amount", amount)
      .not("transfer_account", "is", null)
      .gt("transfer_expires_at", minValidIso)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingAttempt?.transfer_account) {
      return NextResponse.json({
        ok: true,
        reused: true,
        enrollment_id: enrollmentId,
        tx_ref: existingAttempt.tx_ref,
        transfer: {
          account_number: existingAttempt.transfer_account,
          bank_name: existingAttempt.transfer_bank,
          amount: Number(existingAttempt.transfer_amount || amount),
          currency: existingAttempt.currency || "NGN",
          reference: existingAttempt.transfer_reference || "",
          note: existingAttempt.transfer_note || "",
          expires_at: existingAttempt.transfer_expires_at,
        },
      });
    }

    // Generate a fresh Flutterwave virtual bank account via Bank Transfer Charge API
    // Omit `duration` so Flutterwave uses its built-in default 1-hour dynamic expiry
    const isOneTimeUpgrade = isRenewal && resolvedSubType === "one-time";
    const tx_ref = `${
      isOneTimeUpgrade ? "renew-onetime" : isRenewal ? "renew" : "er"
    }-${enrollmentId}-${Date.now()}`;
    const flwPayload = {
      tx_ref,
      amount,
      currency: "NGN",
      email,
      fullname: full_name || email,
      is_permanent: false,
      meta: {
        enrollment_id: enrollmentId,
        success_enroll_id: enrollmentId,
        program_id,
        skill_id,
        kind,
      },
    };

    const flwRes = await fetch(
      "https://api.flutterwave.com/v3/charges?type=bank_transfer",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${FLW_SK}`,
        },
        body: JSON.stringify(flwPayload),
        cache: "no-store",
      }
    );

    const flwJson = await flwRes.json().catch(() => ({}));
    const authMeta = flwJson?.meta?.authorization;

    if (!flwRes.ok || flwJson?.status !== "success" || !authMeta?.transfer_account) {
      console.error("Flutterwave bank_transfer charge failed:", flwJson);
      return NextResponse.json(
        {
          ok: false,
          error: "bank_transfer_unavailable",
          message:
            flwJson?.message ||
            "Could not generate a virtual account right now. Please use Flutterwave Checkout below.",
        },
        { status: 502 }
      );
    }

    const transferAmount = Number(authMeta.transfer_amount || amount);
    const expiresAt = parseExpiration(authMeta.account_expiration);

    // Persist virtual account details immutably in payment_attempts
    await admin.from("payment_attempts").upsert(
      {
        enrollment_id: enrollmentId,
        tx_ref,
        amount,
        currency: "NGN",
        status: "initiated",
        transfer_account: String(authMeta.transfer_account),
        transfer_bank: String(authMeta.transfer_bank || "Bank Transfer"),
        transfer_amount: transferAmount,
        transfer_reference: authMeta.transfer_reference ? String(authMeta.transfer_reference) : null,
        transfer_note: authMeta.transfer_note ? String(authMeta.transfer_note) : null,
        transfer_expires_at: expiresAt,
      },
      { onConflict: "tx_ref" }
    );

    await admin
      .from("enrollments")
      .update({ tx_ref, updated_at: new Date().toISOString() })
      .eq("id", enrollmentId)
      .neq("payment_status", "paid");

    await logPaymentEvent(admin, {
      enrollment_id: enrollmentId,
      event_type: "initiated",
      tx_ref,
      amount: transferAmount,
      currency: "NGN",
      status: "bank_transfer_generated",
      raw_meta: {
        transfer_bank: authMeta.transfer_bank,
        expires_at: expiresAt,
      },
    });

    return NextResponse.json({
      ok: true,
      reused: false,
      enrollment_id: enrollmentId,
      tx_ref,
      transfer: {
        account_number: String(authMeta.transfer_account),
        bank_name: String(authMeta.transfer_bank || "Bank Transfer"),
        amount: transferAmount,
        currency: "NGN",
        reference: authMeta.transfer_reference ? String(authMeta.transfer_reference) : "",
        note: authMeta.transfer_note ? String(authMeta.transfer_note) : "",
        expires_at: expiresAt,
      },
    });
  } catch (e: any) {
    console.error("POST bank-transfer error:", e?.message || e);
    return NextResponse.json(
      { ok: false, error: "server_error", message: "Unexpected error generating bank transfer details." },
      { status: 500 }
    );
  }
}
