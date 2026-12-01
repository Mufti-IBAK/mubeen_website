import crypto from "crypto";
import { SupabaseClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { revalidateCatalogPaths } from "@/lib/revalidate";
import {
  calculateNextExpiry,
  normalizeSubscriptionType,
  resolveAuthoritativePlan,
} from "@/lib/subscription-utils";

function escapeEmailHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendPaymentReceiptEmail(
  admin: SupabaseClient,
  params: {
    enrollmentId: number;
    userEmail?: string | null;
    userName?: string | null;
    programId?: number | null;
    skillId?: number | null;
    programTitle?: string | null;
    amount: number;
    currency: string;
    txRef: string;
    isRenewal: boolean;
  }
): Promise<void> {
  try {
    if (!process.env.RESEND_API_KEY || !params.userEmail) return;
    const resend = new Resend(process.env.RESEND_API_KEY);
    const from =
      process.env.EMAIL_FROM || "Mubeen Academy <onboarding@resend.dev>";
    const site = (
      process.env.NEXT_PUBLIC_SITE_URL || "https://mubeen-website.vercel.app"
    ).replace(/\/$/, "");

    let title = params.programTitle || "";
    if (!title && params.programId) {
      const { data: p } = await admin
        .from("programs")
        .select("title")
        .eq("id", params.programId)
        .maybeSingle();
      if (p?.title) title = p.title;
    } else if (!title && params.skillId) {
      const { data: s } = await admin
        .from("skills")
        .select("title")
        .eq("id", params.skillId)
        .maybeSingle();
      if (s?.title) title = s.title;
    }
    if (!title) title = "Mubeen Academy Enrollment";

    const safeName = escapeEmailHtml(params.userName || "Student");
    const safeTitle = escapeEmailHtml(title);
    const safeRef = escapeEmailHtml(params.txRef);
    const formattedAmount = `${escapeEmailHtml(params.currency)} ${Number(
      params.amount
    ).toLocaleString()}`;

    await resend.emails.send({
      from,
      to: [params.userEmail.trim().toLowerCase()],
      subject: params.isRenewal
        ? `Renewal Confirmed: ${title} — Mubeen Academy`
        : `Payment Confirmed: ${title} — Mubeen Academy`,
      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937; max-width: 560px; margin: 0 auto;">
          <h2 style="color: #059669;">Payment Confirmed!</h2>
          <p>Assalamu 'alaykum <strong>${safeName}</strong>,</p>
          <p>We have received and verified your payment. Your enrollment is now <strong>Active</strong>.</p>
          <div style="background: #f3f4f6; border-radius: 10px; padding: 16px; margin: 16px 0;">
            <p style="margin: 4px 0;"><strong>Program:</strong> ${safeTitle}</p>
            <p style="margin: 4px 0;"><strong>Amount Paid:</strong> ${formattedAmount}</p>
            <p style="margin: 4px 0;"><strong>Reference:</strong> <code>${safeRef}</code></p>
            <p style="margin: 4px 0;"><strong>Enrollment ID:</strong> #${params.enrollmentId}</p>
          </div>
          <p style="margin: 24px 0;">
            <a href="${site}/dashboard/registrations" style="display: inline-block; background: #0284c7; color: #ffffff; text-decoration: none; font-weight: bold; padding: 12px 24px; border-radius: 8px;">
              Open My Registrations &amp; Classroom
            </a>
          </p>
          <p style="font-size: 13px; color: #6b7280;">
            Need help? Reply to this email or contact <a href="mailto:mubeenacademy001@gmail.com">mubeenacademy001@gmail.com</a>.
          </p>
          <p>JazakAllah Khair,<br/>The Mubeen Academy Team</p>
        </div>
      `,
    });
  } catch (err) {
    console.warn("Failed to send automatic payment receipt email:", err);
  }
}

export interface RichPaymentMeta {
  bank_name: string;
  originator_name: string;
  payment_type: string;
  ip_address: string;
  created_at: string;
  paid_at: string;
  flw_ref: string;
  narration: string;
  originator_account?: string;
}

/**
 * Constant-time string comparison to prevent timing attacks on webhook hashes & HMAC signatures.
 */
export function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Resolve server-side HMAC signing secret for payment summary tokens.
 * Never falls back to a hardcoded string in production.
 */
export function getSummarySigningSecret(): string {
  const secret =
    process.env.SUMMARY_SIGNING_SECRET ||
    process.env.FLUTTERWAVE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (secret) return secret;
  if (process.env.NODE_ENV !== "production") {
    return "dev-only-summary-secret";
  }
  throw new Error("Missing server signing secret for payment summary tokens");
}

const SUMMARY_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

export function signSummaryToken(payload: Record<string, unknown>): string {
  const secret = getSummarySigningSecret();
  const stamped = { ...payload, ts: Date.now() };
  const b64 = Buffer.from(JSON.stringify(stamped), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

export function verifySummaryToken(token: string): Record<string, any> | null {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  if (!b64 || !sig) return null;

  try {
    const secret = getSummarySigningSecret();
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(b64)
      .digest("base64url");
    if (!safeEqual(sig, expectedSig)) return null;

    const jsonStr = Buffer.from(b64, "base64url").toString("utf8");
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== "object") return null;

    // Enforce token expiration
    const ts = Number(parsed.ts || 0);
    if (!ts || Date.now() - ts > SUMMARY_TOKEN_TTL_MS) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

/**
 * Verify a transaction directly with Flutterwave's API by transaction ID.
 */
export async function verifyFlutterwaveTransactionById(
  secretKey: string,
  transactionId: string | number
): Promise<any | null> {
  const idStr = String(transactionId).trim();
  if (!/^\d+$/.test(idStr)) return null;

  const res = await fetch(
    `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(idStr)}/verify`,
    {
      headers: { Authorization: `Bearer ${secretKey}` },
      cache: "no-store",
    }
  );
  if (!res.ok) return null;
  const json = await res.json().catch(() => null);
  if (!json || json.status !== "success" || !json.data) return null;
  return json.data;
}

/**
 * Robustly extract payment metadata from Flutterwave payload
 */
export function constructRichMeta(data: any): RichPaymentMeta {
  return {
    bank_name: data.card?.issuer || data.account?.bank_name || data.meta?.bankname || "N/A",
    originator_name: data.customer?.name || data.meta?.originatorname || "N/A",
    payment_type: data.payment_type || "N/A",
    ip_address: data.ip_address || data.ip || "N/A",
    created_at: data.created_at,
    paid_at: data.created_at,
    flw_ref: data.flw_ref,
    narration: data.narration || "Mubeen Academy",
    originator_account: data.meta?.originatoraccountnumber || "N/A",
  };
}

export interface VerificationResult {
  ok: boolean;
  error?: string;
  enrollment_id?: number;
}

/**
 * Append-only audit log helper for public.payment_events.
 * Never throws so audit logging failures don't break payment finalization.
 */
export async function logPaymentEvent(
  admin: SupabaseClient,
  event: {
    enrollment_id?: number | null;
    event_type:
      | "initiated"
      | "webhook_received"
      | "verified"
      | "activated"
      | "renewed"
      | "rejected_mismatch"
      | "rejected_replay"
      | "refunded"
      | "sync_matched";
    tx_ref?: string | null;
    transaction_id?: string | null;
    flw_ref?: string | null;
    amount?: number | null;
    currency?: string | null;
    status?: string | null;
    reason?: string | null;
    actor_id?: string | null;
    raw_meta?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await admin.from("payment_events").insert({
      enrollment_id: event.enrollment_id ?? null,
      event_type: event.event_type,
      provider: "flutterwave",
      tx_ref: event.tx_ref ?? null,
      transaction_id: event.transaction_id ?? null,
      flw_ref: event.flw_ref ?? null,
      amount: event.amount ?? null,
      currency: event.currency ?? null,
      status: event.status ?? null,
      reason: event.reason ?? null,
      actor_id: event.actor_id ?? null,
      raw_meta: event.raw_meta ?? {},
    });
  } catch (err) {
    console.warn("Failed to write payment_events audit log:", err);
  }
}

/**
 * Shared utility to finalize a payment in the database.
 * Enforces replay protection, authoritative price/currency verification,
 * atomic paid transition, and subscription expiry updates.
 */
export async function finalizePayment(
  admin: SupabaseClient,
  params: {
    enrollmentId: number;
    amount: number;
    currency: string;
    transactionId: string;
    flwRef: string;
    txRef: string;
    richMeta: RichPaymentMeta;
  }
): Promise<VerificationResult> {
  // 0. Basic sanity check on incoming payment figures
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    return { ok: false, error: "invalid_amount" };
  }
  if (!params.transactionId || !params.txRef) {
    return { ok: false, error: "incomplete_payment_data" };
  }

  // 1. Replay Protection: ensure this Flutterwave transaction_id is not already used on another enrollment
  const { data: existingTx } = await admin
    .from("enrollments")
    .select("id")
    .eq("transaction_id", params.transactionId)
    .neq("id", params.enrollmentId)
    .maybeSingle();

  if (existingTx) {
    console.error(
      `Security alert: Replay attempt detected for Flutterwave transaction_id=${params.transactionId} (already linked to enrollment #${existingTx.id}, attempted on #${params.enrollmentId})`
    );
    await logPaymentEvent(admin, {
      enrollment_id: params.enrollmentId,
      event_type: "rejected_replay",
      tx_ref: params.txRef,
      transaction_id: params.transactionId,
      flw_ref: params.flwRef,
      amount: params.amount,
      currency: params.currency,
      status: "rejected",
      reason: `transaction_id already linked to enrollment #${existingTx.id}`,
    });
    return { ok: false, error: "transaction_already_used" };
  }

  // 2. Fetch the enrollment to get entity details and plan info
  const { data: enrollment, error: fetchErr } = await admin
    .from("enrollments")
    .select("id, user_id, user_name, user_email, program_id, skill_id, program_title, type, status, payment_status, plan_id, amount, currency, subscription_type, expires_at, transaction_id")
    .eq("id", params.enrollmentId)
    .maybeSingle();

  if (fetchErr || !enrollment) {
    return { ok: false, error: "enrollment_not_found" };
  }

  const isRenewal = params.txRef.startsWith("renew-");

  // Idempotent skip if this exact transaction was already recorded, or if non-renewal is already paid
  if (enrollment.transaction_id === params.transactionId) {
    return { ok: true, enrollment_id: params.enrollmentId };
  }
  if (!isRenewal && (enrollment.status === "active" || enrollment.payment_status === "paid")) {
    return { ok: true, enrollment_id: params.enrollmentId };
  }

  // 3. Authoritative price & currency verification (supports dual recurring + one-time plans)
  const kind = (enrollment.type || "program") as "program" | "skill" | "donation" | "other";
  const entityId = kind === "program" ? enrollment.program_id : enrollment.skill_id;

  // Check if this tx_ref corresponds to a specific plan upgrade (e.g. renew-onetime-{id}-...)
  const isOneTimeUpgrade = params.txRef.startsWith("renew-onetime-");
  let subType = isOneTimeUpgrade
    ? "one-time"
    : enrollment.subscription_type
    ? normalizeSubscriptionType(enrollment.subscription_type)
    : null;
  let resolvedPlanId: number | null = enrollment.plan_id
    ? Number(enrollment.plan_id)
    : null;
  let expectedPrice: number | null = null;
  let expectedCurrency: string | null = null;

  if ((kind === "program" || kind === "skill") && entityId) {
    const plan = await resolveAuthoritativePlan(admin, {
      entityType: kind,
      entityId: Number(entityId),
      planId: isOneTimeUpgrade ? null : resolvedPlanId,
      subscriptionType: isOneTimeUpgrade ? "one-time" : subType,
    });

    if (plan) {
      expectedPrice = Number(plan.price || 0);
      expectedCurrency = (plan.currency || "NGN").toUpperCase();
      subType = normalizeSubscriptionType(plan.subscription_type);
      resolvedPlanId = plan.id;
    }
  } else if (enrollment.amount && Number(enrollment.amount) > 0) {
    expectedPrice = Number(enrollment.amount);
    expectedCurrency = (enrollment.currency || "NGN").toUpperCase();
  }

  const paidCurrency = (params.currency || "NGN").toUpperCase();

  if (expectedPrice !== null && expectedPrice > 0) {
    if (params.amount < expectedPrice || (expectedCurrency && paidCurrency !== expectedCurrency)) {
      console.error(
        `Security alert: Payment amount/currency mismatch on Enrollment #${params.enrollmentId}. Paid ${params.amount} ${paidCurrency}, expected >= ${expectedPrice} ${expectedCurrency}`
      );
      await logPaymentEvent(admin, {
        enrollment_id: params.enrollmentId,
        event_type: "rejected_mismatch",
        tx_ref: params.txRef,
        transaction_id: params.transactionId,
        flw_ref: params.flwRef,
        amount: params.amount,
        currency: paidCurrency,
        status: "rejected",
        reason: `Expected >= ${expectedPrice} ${expectedCurrency}`,
      });
      return { ok: false, error: "amount_or_currency_mismatch" };
    }
  }

  // 4. Program-start-anchored Expiry Logic for Subscriptions
  let programStartDate: string | null = null;
  if (kind === "program" && enrollment.program_id) {
    const { data: progRow } = await admin
      .from("programs")
      .select("start_date")
      .eq("id", enrollment.program_id)
      .maybeSingle();
    programStartDate = (progRow as any)?.start_date ?? null;
  } else if (kind === "skill" && enrollment.skill_id) {
    const { data: skillRow } = await admin
      .from("skills")
      .select("start_date")
      .eq("id", enrollment.skill_id)
      .maybeSingle();
    programStartDate = (skillRow as any)?.start_date ?? null;
  }

  const effectiveSubType = subType ? normalizeSubscriptionType(subType) : "one-time";
  const expiresAt = calculateNextExpiry({
    subscriptionType: effectiveSubType,
    programStartDate,
    currentExpiresAt: enrollment.expires_at,
    isRenewal: isRenewal && !isOneTimeUpgrade,
  });

  // 5. Conditional update to prevent double-activation races (webhook + redirect verify)
  const updatePayload: Record<string, unknown> = {
    status: "active",
    payment_status: "paid",
    amount: params.amount,
    currency: paidCurrency,
    transaction_id: params.transactionId,
    tx_ref: params.txRef,
    flw_ref: params.flwRef,
    payment_meta: params.richMeta,
    subscription_type: effectiveSubType,
    expires_at: expiresAt,
    updated_at: new Date().toISOString(),
  };

  if (resolvedPlanId) updatePayload.plan_id = resolvedPlanId;

  let updateQuery = admin
    .from("enrollments")
    .update(updatePayload)
    .eq("id", params.enrollmentId);

  if (isRenewal) {
    // Prevent duplicate renewal processing for the same transaction_id
    updateQuery = updateQuery.neq("transaction_id", params.transactionId);
  } else {
    updateQuery = updateQuery.neq("payment_status", "paid");
  }

  const { error: updateErr } = await updateQuery;

  if (updateErr) {
    console.error(`Failed to update enrollment #${params.enrollmentId}:`, updateErr);
    return { ok: false, error: updateErr.message };
  }

  // 6. Sync payment_attempts table (mark winning attempt verified, supersede earlier initiated attempts)
  try {
    await admin
      .from("payment_attempts")
      .upsert(
        {
          enrollment_id: params.enrollmentId,
          tx_ref: params.txRef,
          amount: params.amount,
          currency: paidCurrency,
          status: "verified",
          flw_transaction_id: params.transactionId,
          flw_ref: params.flwRef,
          verified_at: new Date().toISOString(),
        },
        { onConflict: "tx_ref" }
      );

    await admin
      .from("payment_attempts")
      .update({ status: "superseded" })
      .eq("enrollment_id", params.enrollmentId)
      .eq("status", "initiated")
      .neq("tx_ref", params.txRef);
  } catch (attemptErr) {
    console.warn("Failed to sync payment_attempts:", attemptErr);
  }

  // 7. Auto-cancel any duplicate pending/unpaid enrollments for the same user + program/skill
  if (!isRenewal && (enrollment.program_id || enrollment.skill_id)) {
    try {
      let dupQuery = admin
        .from("enrollments")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("status", "pending")
        .eq("payment_status", "unpaid")
        .neq("id", params.enrollmentId);

      if (enrollment.program_id) {
        dupQuery = dupQuery.eq("program_id", enrollment.program_id);
      } else if (enrollment.skill_id) {
        dupQuery = dupQuery.eq("skill_id", enrollment.skill_id);
      }

      if (enrollment.user_id) {
        dupQuery = dupQuery.eq("user_id", enrollment.user_id);
      } else if (enrollment.user_email) {
        dupQuery = dupQuery.ilike("user_email", enrollment.user_email);
      } else {
        dupQuery = null as any;
      }

      if (dupQuery) {
        await dupQuery;
      }
    } catch (dupErr) {
      console.warn("Failed to supersede duplicate pending enrollments:", dupErr);
    }
  }

  await logPaymentEvent(admin, {
    enrollment_id: params.enrollmentId,
    event_type: isRenewal ? "renewed" : "activated",
    tx_ref: params.txRef,
    transaction_id: params.transactionId,
    flw_ref: params.flwRef,
    amount: params.amount,
    currency: paidCurrency,
    status: "paid",
    raw_meta: params.richMeta as unknown as Record<string, unknown>,
  });

  // 8. Automatically send confirmation receipt email to the student (never blocks activation)
  await sendPaymentReceiptEmail(admin, {
    enrollmentId: params.enrollmentId,
    userEmail: enrollment.user_email,
    userName: (enrollment as any).user_name,
    programId: enrollment.program_id,
    skillId: enrollment.skill_id,
    programTitle: (enrollment as any).program_title,
    amount: params.amount,
    currency: paidCurrency,
    txRef: params.txRef,
    isRenewal,
  });

  revalidateCatalogPaths();
  return { ok: true, enrollment_id: params.enrollmentId };
}

/**
 * Record an immutable checkout attempt so retrying "Pay Now" never orphans an earlier paid tx_ref.
 */
export async function recordPaymentAttempt(
  admin: SupabaseClient,
  params: {
    enrollmentId: number;
    txRef: string;
    amount: number;
    currency: string;
  }
): Promise<void> {
  try {
    await admin.from("payment_attempts").upsert(
      {
        enrollment_id: params.enrollmentId,
        tx_ref: params.txRef,
        amount: params.amount,
        currency: (params.currency || "NGN").toUpperCase(),
        status: "initiated",
      },
      { onConflict: "tx_ref", ignoreDuplicates: true }
    );
    await logPaymentEvent(admin, {
      enrollment_id: params.enrollmentId,
      event_type: "initiated",
      tx_ref: params.txRef,
      amount: params.amount,
      currency: (params.currency || "NGN").toUpperCase(),
      status: "initiated",
    });
  } catch (err) {
    console.warn("Failed to record payment attempt:", err);
  }
}

export async function verifyFlutterwaveByRef(
  secretKey: string,
  txRef: string
): Promise<any | null> {
  const res = await fetch(
    `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(
      txRef
    )}`,
    {
      headers: { Authorization: `Bearer ${secretKey}` },
      cache: "no-store",
    }
  );
  if (!res.ok) return null;
  const json = await res.json().catch(() => null);
  if (!json || json.status !== "success" || !json.data) return null;
  return json.data;
}

export async function findFlutterwaveTransactionsByEmail(
  secretKey: string,
  email: string
): Promise<any[]> {
  const url = `https://api.flutterwave.com/v3/transactions?customer_email=${encodeURIComponent(
    email
  )}&status=successful&limit=15`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${secretKey}` },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const json = await res.json().catch(() => ({}));
  return Array.isArray(json.data) ? json.data : [];
}

export function candidateMatchesEnrollment(
  candidate: any,
  enrollmentId: number,
  knownTxRefs?: Set<string>
): boolean {
  const ref = String(candidate?.tx_ref || "");
  if (knownTxRefs && knownTxRefs.has(ref)) return true;

  const m = /^(?:se|er|draft|renew-onetime|renew)-(\d+)(?:-|$)/.exec(ref);
  if (m && Number(m[1]) === enrollmentId) return true;

  const metaId =
    candidate?.meta?.enrollment_id ?? candidate?.meta?.success_enroll_id;
  if (metaId !== undefined && Number(metaId) === enrollmentId) return true;

  return false;
}

export interface MultiAttemptVerifyResult {
  ok: boolean;
  alreadyPaid?: boolean;
  verified?: boolean;
  enrollmentId: number;
  error?: string;
  data?: any;
  richMeta?: RichPaymentMeta;
}

/**
 * Unified multi-attempt verification engine.
 * Checks preferredTxRef, enrollments.tx_ref, ALL historical payment_attempts for this enrollment,
 * and finally a strictly scoped email fallback before finalizing.
 */
export async function verifyEnrollmentWithFlutterwave(
  admin: SupabaseClient,
  secretKey: string,
  enrollmentId: number,
  preferredTxRef?: string | null
): Promise<MultiAttemptVerifyResult> {
  const { data: row } = await admin
    .from("enrollments")
    .select(
      "id, program_id, skill_id, status, payment_status, user_email, tx_ref, transaction_id"
    )
    .eq("id", enrollmentId)
    .maybeSingle();

  if (!row) {
    return { ok: false, enrollmentId, error: "not_found" };
  }

  const isRenewal = Boolean(preferredTxRef?.startsWith("renew-"));
  if (
    !isRenewal &&
    (row.status === "paid" ||
      row.status === "active" ||
      row.payment_status === "paid")
  ) {
    return { ok: true, alreadyPaid: true, enrollmentId };
  }

  // Gather ALL candidate tx_refs (preferred, current enrollment.tx_ref, and every row in payment_attempts)
  const { data: attempts } = await admin
    .from("payment_attempts")
    .select("tx_ref")
    .eq("enrollment_id", enrollmentId)
    .order("created_at", { ascending: false })
    .limit(20);

  const orderedRefs: string[] = [];
  const seen = new Set<string>();
  const addRef = (r?: string | null) => {
    const clean = (r || "").trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      orderedRefs.push(clean);
    }
  };

  addRef(preferredTxRef);
  addRef(row.tx_ref);
  for (const a of attempts || []) {
    addRef(a.tx_ref);
  }

  let verifiedData: any = null;

  // 1. Check every recorded tx_ref for this enrollment against Flutterwave
  for (const ref of orderedRefs) {
    const candidate = await verifyFlutterwaveByRef(secretKey, ref);
    if (
      candidate &&
      candidate.status === "successful" &&
      candidateMatchesEnrollment(candidate, enrollmentId, seen)
    ) {
      verifiedData = candidate;
      break;
    }
  }

  // 2. Scoped email fallback: match any successful transaction for this email belonging to this enrollmentId
  if (!verifiedData && row.user_email) {
    const candidates = await findFlutterwaveTransactionsByEmail(
      secretKey,
      row.user_email
    );
    for (const candidate of candidates) {
      if (candidate?.status !== "successful" || !candidate?.id) continue;
      if (!candidateMatchesEnrollment(candidate, enrollmentId, seen)) continue;

      const { data: alreadyUsed } = await admin
        .from("enrollments")
        .select("id")
        .eq("transaction_id", String(candidate.id))
        .neq("id", enrollmentId)
        .maybeSingle();
      if (alreadyUsed) continue;

      const verified = await verifyFlutterwaveTransactionById(
        secretKey,
        candidate.id
      );
      if (
        verified &&
        verified.status === "successful" &&
        candidateMatchesEnrollment(verified, enrollmentId, seen)
      ) {
        verifiedData = verified;
        break;
      }
    }
  }

  if (!verifiedData || verifiedData.status !== "successful") {
    return { ok: false, enrollmentId, error: "payment_validation_failed" };
  }

  if (!verifiedData.id || !verifiedData.tx_ref) {
    return { ok: false, enrollmentId, error: "incomplete_payment_data" };
  }

  const amount = Number(verifiedData.amount || 0);
  const currency = String(verifiedData.currency || "NGN");
  const richMeta = constructRichMeta(verifiedData);

  const { ok: finalOk, error: finalErr } = await finalizePayment(admin, {
    enrollmentId,
    amount,
    currency,
    transactionId: String(verifiedData.id),
    flwRef: verifiedData.flw_ref,
    txRef: verifiedData.tx_ref,
    richMeta,
  });

  if (!finalOk) {
    return { ok: false, enrollmentId, error: finalErr || "update_failed" };
  }

  return {
    ok: true,
    verified: true,
    enrollmentId,
    data: verifiedData,
    richMeta,
  };
}
