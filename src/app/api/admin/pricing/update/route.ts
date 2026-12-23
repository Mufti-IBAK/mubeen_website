import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/admin-auth";
import { revalidateCatalogPaths } from "@/lib/revalidate";
import {
  isRecurringSubscription,
  normalizeSubscriptionType,
} from "@/lib/subscription-utils";

function env(name: string, fallback?: string) {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v as string;
}

export async function POST(req: NextRequest) {
  try {
    const adminUser = await requireAdmin(req);
    if (!adminUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const serviceKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) {
      return NextResponse.json(
        { ok: false, error: "Service role key not configured" },
        { status: 500 }
      );
    }
    const supabaseAdmin = createClient(
      env("NEXT_PUBLIC_SUPABASE_URL"),
      serviceKey
    );

    const body = await req.json();
    const entity_type = body?.entity_type as "program" | "skill";
    const entity_id = Number(body?.entity_id);
    const subscription_type = normalizeSubscriptionType(
      body?.subscription_type || "monthly"
    );
    const isFree = subscription_type === "free";
    const price = isFree ? 0 : Number(body?.price);
    const currency = String(body?.currency || "NGN").toUpperCase();
    const enable_one_time = !isFree && Boolean(body?.enable_one_time);
    const one_time_price = isFree ? 0 : Number(body?.one_time_price || 0);

    if (
      !["program", "skill"].includes(entity_type) ||
      !entity_id ||
      Number.isNaN(entity_id) ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      return NextResponse.json(
        { error: "Missing or invalid required fields" },
        { status: 400 }
      );
    }

    // 1. Deactivate all existing plans for this entity first so stale periods/currencies don't linger
    await supabaseAdmin
      .from("pricing_plans")
      .update({ is_active: false })
      .eq("entity_type", entity_type)
      .eq("entity_id", entity_id);

    // 2. Upsert primary plan as active
    const { error: primaryErr } = await supabaseAdmin
      .from("pricing_plans")
      .upsert(
        {
          entity_type,
          entity_id,
          price,
          currency,
          subscription_type,
          is_active: true,
        },
        {
          onConflict: "entity_type, entity_id, subscription_type, currency",
        }
      );

    if (primaryErr) throw primaryErr;

    // 3. If primary is recurring and optional one-time full payment is enabled, upsert the one-time plan too
    if (
      isRecurringSubscription(subscription_type) &&
      enable_one_time &&
      Number.isFinite(one_time_price) &&
      one_time_price > 0
    ) {
      const { error: oneTimeErr } = await supabaseAdmin
        .from("pricing_plans")
        .upsert(
          {
            entity_type,
            entity_id,
            price: one_time_price,
            currency,
            subscription_type: "one-time",
            is_active: true,
          },
          {
            onConflict: "entity_type, entity_id, subscription_type, currency",
          }
        );

      if (oneTimeErr) throw oneTimeErr;
    }

    revalidateCatalogPaths();
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    console.error("Pricing Update Error:", error);
    return NextResponse.json(
      { error: error.message || "Server Error" },
      { status: 500 }
    );
  }
}
