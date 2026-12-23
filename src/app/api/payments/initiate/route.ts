import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { recordPaymentAttempt } from "@/lib/payment-utils";
import {
  normalizeSubscriptionType,
  resolveAuthoritativePlan,
} from "@/lib/subscription-utils";

function required(name: string, v: string | null) {
  if (!v) throw new Error(`Missing ${name}`);
  return v;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function POST(req: NextRequest) {
  try {
    const ct = req.headers.get("content-type") || "";
    let body: any = {};
    if (ct.includes("application/json")) body = await req.json();
    else {
      const form = await req.formData();
      form.forEach((v, k) => (body[k] = String(v)));
    }

    const full_name = required("full_name", body.full_name ?? null);
    let email = required("email", body.email ?? null);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    const kind = required("kind", body.kind ?? null) as
      | "program"
      | "donation"
      | "other"
      | "skill";
    if (!["program", "skill", "donation", "other"].includes(kind)) {
      return NextResponse.json(
        { ok: false, error: "invalid_payment_kind" },
        { status: 400 }
      );
    }

    let amount = Number(body.amount ?? 0);
    let currency = String(body.currency || "NGN").toUpperCase();
    const program_id = body.program_id ? Number(body.program_id) : null;
    const skill_id =
      body.skill_id || body.meta?.skill_id
        ? Number(body.skill_id || body.meta?.skill_id)
        : null;
    const description = (body.description as string) || null;

    const url = required(
      "NEXT_PUBLIC_SUPABASE_URL",
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? null
    );
    const anon = required(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? null
    );
    const service = required(
      "SUPABASE_SERVICE_ROLE_KEY",
      process.env.SUPABASE_SERVICE_ROLE_KEY ?? null
    );
    const admin = createClient(url, service);

    // Cryptographically verify user identity via Supabase Auth (never raw base64 JWT decode)
    let user_id: string | null = null;
    let sessionEmail: string | null = null;

    const authHeader =
      req.headers.get("authorization") ||
      req.headers.get("Authorization") ||
      "";
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      const jwt = authHeader.slice(7).trim();
      if (jwt) {
        const authClient = createClient(url, anon);
        const { data: uData } = await authClient.auth.getUser(jwt);
        user_id = uData.user?.id ?? null;
        sessionEmail = uData.user?.email ?? null;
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
        const { data: uData } = await s.auth.getUser();
        user_id = uData.user?.id ?? null;
        sessionEmail = uData.user?.email ?? null;
      } catch {}
    }

    if (!emailRegex.test(email) && sessionEmail) {
      email = sessionEmail;
    }

    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { ok: false, error: "A valid email address is required for payment." },
        { status: 400 }
      );
    }

    // Resolve authoritative price BEFORE writing to enrollments for program/skill payments
    const resolvedEntityId =
      kind === "program" ? program_id : kind === "skill" ? skill_id : null;
    const requestedPlanId = body.plan_id ? Number(body.plan_id) : null;
    const requestedSubType = body.subscription_type
      ? normalizeSubscriptionType(String(body.subscription_type))
      : null;
    let resolvedPlanId: number | null = requestedPlanId;
    let resolvedSubType: string | null = requestedSubType;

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
            { ok: false, error: "This program is free — no payment required." },
            { status: 400 }
          );
        }
        amount = plan.price;
        currency = plan.currency;
        resolvedPlanId = plan.id;
        resolvedSubType = plan.subscription_type;
      } else if (!Number.isFinite(amount) || amount <= 0) {
        return NextResponse.json(
          { ok: false, error: "pricing_not_configured" },
          { status: 400 }
        );
      }
    }

    // If client passes an existing enrollment row, verify ownership & unpaid state before updating
    const incomingId =
      body.enrollment_id || body.success_enroll_id
        ? Number(body.enrollment_id || body.success_enroll_id)
        : null;
    const isRenewal = Boolean(body.is_renewal || body.meta?.type === "renewal");
    const wantsJson = body.response_mode === "json";

    let id: number;
    if (incomingId) {
      if (Number.isNaN(incomingId) || incomingId <= 0) {
        return NextResponse.json(
          { ok: false, error: "invalid_enrollment_id" },
          { status: 400 }
        );
      }

      const { data: existing, error: fetchErr } = await admin
        .from("enrollments")
        .select("id, user_id, status, payment_status, amount, currency")
        .eq("id", incomingId)
        .maybeSingle();

      if (fetchErr || !existing) {
        return NextResponse.json(
          { ok: false, error: "enrollment_not_found" },
          { status: 404 }
        );
      }

      if (
        !isRenewal &&
        ((existing as any).status === "active" ||
          (existing as any).status === "paid" ||
          (existing as any).payment_status === "paid")
      ) {
        return NextResponse.json(
          { ok: false, error: "enrollment_already_paid" },
          { status: 409 }
        );
      }

      // Prevent IDOR: if the enrollment belongs to a user, only that user can initiate payment for it
      if ((existing as any).user_id && (existing as any).user_id !== user_id) {
        return NextResponse.json(
          { ok: false, error: "forbidden" },
          { status: 403 }
        );
      }

      // If pricing_plans had no row, fall back to the server-stored enrollment amount rather than trusting client input
      if (
        (kind === "program" || kind === "skill") &&
        Number((existing as any).amount) > 0 &&
        (!Number.isFinite(amount) || amount <= 0)
      ) {
        amount = Number((existing as any).amount);
        currency = String((existing as any).currency || currency).toUpperCase();
      }

      if (!Number.isFinite(amount) || amount <= 0) {
        return NextResponse.json(
          { ok: false, error: "invalid_amount" },
          { status: 400 }
        );
      }

      if (!isRenewal) {
        const updateFields: Record<string, unknown> = {
          user_name: full_name,
          user_email: email,
          amount,
          currency,
          description,
        };
        if (resolvedPlanId) updateFields.plan_id = resolvedPlanId;
        if (resolvedSubType) updateFields.subscription_type = resolvedSubType;

        const { error: updErr } = await admin
          .from("enrollments")
          .update(updateFields)
          .eq("id", incomingId)
          .neq("payment_status", "paid");

        if (updErr) {
          return NextResponse.json(
            { ok: false, error: updErr.message },
            { status: 500 }
          );
        }
      }
      id = incomingId;
    } else {
      if (!Number.isFinite(amount) || amount <= 0) {
        return NextResponse.json(
          { ok: false, error: "invalid_amount" },
          { status: 400 }
        );
      }

      // Idempotent reuse: if this user already has a pending/unpaid enrollment for the same program or skill,
      // reuse it instead of creating duplicate pending rows on mobile reloads / retries.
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
        if (existingPending?.id) {
          reusedId = Number(existingPending.id);
          await admin
            .from("enrollments")
            .update({
              user_name: full_name,
              user_email: email,
              amount,
              currency,
              description,
              updated_at: new Date().toISOString(),
            })
            .eq("id", reusedId)
            .neq("payment_status", "paid");
        }
      }

      if (reusedId) {
        id = reusedId;
      } else {
        const tx_ref_temp = `er-temp-${Date.now()}`;
        const { data: inserted, error: insErr } = await admin
          .from("enrollments")
          .insert({
            user_id,
            user_name: full_name,
            user_email: email,
            type: kind,
            program_id,
            skill_id,
            amount,
            currency,
            description,
            status: "pending",
            payment_status: "unpaid",
            tx_ref: tx_ref_temp,
          })
          .select("id")
          .single();

        if (insErr) {
          return NextResponse.json(
            { ok: false, error: insErr.message },
            { status: 500 }
          );
        }
        id = inserted!.id as number;
      }
    }

    const isOneTimeUpgrade =
      isRenewal && resolvedSubType === "one-time";
    const tx_ref = `${
      isOneTimeUpgrade ? "renew-onetime" : isRenewal ? "renew" : "er"
    }-${id}-${Date.now()}`;
    // Always preserve this checkout attempt immutably in payment_attempts
    await recordPaymentAttempt(admin, {
      enrollmentId: id,
      txRef: tx_ref,
      amount,
      currency,
    });
    if (!isRenewal) {
      await admin.from("enrollments").update({ tx_ref }).eq("id", id);
    }

    const FLW_SK = required(
      "FLUTTERWAVE_SECRET_KEY",
      process.env.FLUTTERWAVE_SECRET_KEY ?? null
    );
    const origin = req.nextUrl.origin;
    const site =
      process.env.NEXT_PUBLIC_SITE_URL &&
      /^https?:\/\//i.test(process.env.NEXT_PUBLIC_SITE_URL)
        ? process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "")
        : origin;
    const redirect_url = `${site}/payment-success?ref=${encodeURIComponent(
      tx_ref
    )}`;

    const payload = {
      tx_ref,
      amount,
      currency,
      redirect_url,
      customer: { email, name: full_name },
      meta: {
        success_enroll_id: id,
        enrollment_id: id,
        program_id,
        skill_id,
        kind,
      },
      customizations: {
        title: "Mubeen Academy",
        description: "Payment",
        logo: `${site}/logo.png`,
      },
    };

    const res = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${FLW_SK}`,
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    const link = json?.data?.link as string | undefined;

    if (!res.ok || !link) {
      return NextResponse.json(
        { ok: false, error: "failed_to_create_payment" },
        { status: 500 }
      );
    }

    // Validate that Flutterwave returned a safe HTTPS URL before redirecting
    let safeLink: string;
    try {
      const parsed = new URL(link);
      if (parsed.protocol !== "https:") {
        throw new Error("Non-HTTPS payment URL");
      }
      safeLink = parsed.toString();
    } catch {
      return NextResponse.json(
        { ok: false, error: "invalid_payment_redirect" },
        { status: 502 }
      );
    }

    if (wantsJson) {
      return NextResponse.json({ ok: true, url: safeLink, tx_ref });
    }

    const escapedHref = escapeHtmlAttr(safeLink);
    const html = `<!doctype html>
<html><head><meta http-equiv="refresh" content="0;url=${escapedHref}"><script>location.replace(${JSON.stringify(
      safeLink
    )})</script></head>
<body style="font-family: system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, Cantarell, Noto Sans, Helvetica, Arial, sans-serif;">
<p>Redirecting to payment… If you are not redirected automatically, <a href="${escapedHref}">click here</a>.</p>
</body></html>`;
    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch (e: any) {
    console.error("initiate payment error", e);
    return NextResponse.json(
      { ok: false, error: "server_error" },
      { status: 500 }
    );
  }
}
