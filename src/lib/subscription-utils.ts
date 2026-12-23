import type { SupabaseClient } from "@supabase/supabase-js";

export type CanonicalSubType = "weekly" | "monthly" | "yearly" | "one-time" | "free";

export interface PricingPlanRow {
  id: number;
  entity_type: "program" | "skill";
  entity_id: number;
  price: number;
  currency: string;
  subscription_type: string;
  is_active?: boolean | null;
}

export function normalizeSubscriptionType(
  raw?: string | null
): CanonicalSubType {
  const s = String(raw || "")
    .trim()
    .toLowerCase();
  if (s === "free" || s === "gratis") return "free";
  if (s === "weekly") return "weekly";
  if (s === "yearly" || s === "annual") return "yearly";
  if (s === "one-time" || s === "once" || s === "onetime" || s === "one_time") {
    return "one-time";
  }
  return "monthly";
}

export function isFreeSubscription(
  raw?: string | null,
  price?: number | null
): boolean {
  if (normalizeSubscriptionType(raw) === "free") return true;
  if (price !== undefined && price !== null && Number(price) === 0) return true;
  return false;
}

export function isRecurringSubscription(raw?: string | null): boolean {
  const norm = normalizeSubscriptionType(raw);
  return norm === "weekly" || norm === "monthly" || norm === "yearly";
}

export function formatPeriodLabel(raw?: string | null): string {
  const norm = normalizeSubscriptionType(raw);
  if (norm === "free") return "Free";
  if (norm === "weekly") return "Weekly";
  if (norm === "monthly") return "Monthly";
  if (norm === "yearly") return "Yearly";
  return "One-Time";
}

export function parseDateSafe(raw?: string | Date | null): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : new Date(raw.getTime());
  }
  const str = String(raw).trim();
  if (!str) return null;
  // Date-only ISO string (e.g. "2026-04-01"): anchor at UTC midnight so timezone never shifts the calendar day
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(`${str}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Add `periods` billing cycles to `base` in UTC, safely clamping month-end dates
 * (e.g., Jan 31 + 1 month -> Feb 28/29 instead of Mar 3).
 */
export function addBillingPeriod(
  base: Date,
  subType: "weekly" | "monthly" | "yearly",
  periods = 1
): Date {
  const d = new Date(base.getTime());
  if (subType === "weekly") {
    d.setUTCDate(d.getUTCDate() + 7 * periods);
    return d;
  }
  if (subType === "monthly") {
    const origDay = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + periods);
    const maxDay = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)
    ).getUTCDate();
    d.setUTCDate(Math.min(origDay, maxDay));
    return d;
  }
  // yearly
  const origDay = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCFullYear(d.getUTCFullYear() + periods);
  const maxDay = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)
  ).getUTCDate();
  d.setUTCDate(Math.min(origDay, maxDay));
  return d;
}

/**
 * Program-start-anchored billing period calculator.
 * - One-time payments return null (no expiry / paid in full).
 * - Initial recurring payments anchor to `programStartDate` (fallback `now` if unset),
 *   stepping forward by exact billing cycles if the program started in a prior cycle.
 * - Renewals advance from `currentExpiresAt` (fallback `programStartDate` -> `now`) by +1 cycle,
 *   stepping forward if multiple cycles elapsed while unpaid.
 */
export function calculateNextExpiry(params: {
  subscriptionType?: string | null;
  programStartDate?: string | Date | null;
  currentExpiresAt?: string | Date | null;
  isRenewal?: boolean;
  now?: Date;
}): string | null {
  const norm = normalizeSubscriptionType(params.subscriptionType);
  if (norm === "one-time" || norm === "free") return null;

  const now = params.now ? new Date(params.now.getTime()) : new Date();
  const start = parseDateSafe(params.programStartDate);
  const currentExp = parseDateSafe(params.currentExpiresAt);

  if (params.isRenewal) {
    const anchor = currentExp || start || now;
    let step = 1;
    let next = addBillingPeriod(anchor, norm, step);
    while (next.getTime() <= now.getTime() && step < 120) {
      step++;
      next = addBillingPeriod(anchor, norm, step);
    }
    return next.toISOString();
  }

  // Initial payment: anchor strictly to programStartDate when available
  const anchor = start || now;
  let step = 1;
  let next = addBillingPeriod(anchor, norm, step);
  while (next.getTime() <= now.getTime() && step < 120) {
    step++;
    next = addBillingPeriod(anchor, norm, step);
  }
  return next.toISOString();
}

/**
 * Deterministic plan picker when a program/skill has multiple active plans (e.g. Monthly + One-Time).
 */
export function pickPreferredPlan(
  plans: PricingPlanRow[],
  prefs?: { planId?: number | null; subscriptionType?: string | null }
): PricingPlanRow | null {
  if (!plans || plans.length === 0) return null;

  const active = plans.filter((p) => p.is_active !== false);
  const pool = active.length > 0 ? active : plans;

  if (prefs?.planId) {
    const byId = plans.find((p) => Number(p.id) === Number(prefs.planId));
    if (byId) return byId;
  }

  if (prefs?.subscriptionType) {
    const target = normalizeSubscriptionType(prefs.subscriptionType);
    const byType = pool.find(
      (p) => normalizeSubscriptionType(p.subscription_type) === target
    );
    if (byType) return byType;
  }

  // Default priority: free -> monthly -> weekly -> yearly -> one-time
  const order: CanonicalSubType[] = ["free", "monthly", "weekly", "yearly", "one-time"];
  for (const t of order) {
    const match = pool.find(
      (p) => normalizeSubscriptionType(p.subscription_type) === t
    );
    if (match) return match;
  }

  return pool[0] || null;
}

/**
 * Server-side authoritative plan resolver (safe for multi-plan programs; never uses fragile .maybeSingle()).
 */
export async function resolveAuthoritativePlan(
  admin: SupabaseClient,
  params: {
    entityType: "program" | "skill";
    entityId: number;
    planId?: number | null;
    subscriptionType?: string | null;
  }
): Promise<PricingPlanRow | null> {
  const { data: rows } = await admin
    .from("pricing_plans")
    .select("id, entity_type, entity_id, price, currency, subscription_type, is_active")
    .eq("entity_type", params.entityType)
    .eq("entity_id", params.entityId)
    .order("id", { ascending: true });

  const normalizedRows: PricingPlanRow[] = ((rows as any[]) || []).map((r) => ({
    id: Number(r.id),
    entity_type: r.entity_type,
    entity_id: Number(r.entity_id),
    price: Number(r.price || 0),
    currency: String(r.currency || "NGN").toUpperCase(),
    subscription_type: normalizeSubscriptionType(r.subscription_type),
    is_active: r.is_active !== false,
  }));

  const picked = pickPreferredPlan(normalizedRows, {
    planId: params.planId,
    subscriptionType: params.subscriptionType,
  });
  if (picked && (picked.price > 0 || isFreeSubscription(picked.subscription_type, picked.price))) {
    return picked;
  }

  // Legacy fallback to program_plans only if pricing_plans had no match
  if (params.entityType === "program") {
    const { data: legacy } = await admin
      .from("program_plans")
      .select("id, price, currency")
      .eq("program_id", params.entityId)
      .eq("plan_type", "individual")
      .is("family_size", null)
      .limit(1)
      .maybeSingle();

    if (legacy && Number((legacy as any).price) > 0) {
      return {
        id: Number((legacy as any).id),
        entity_type: "program",
        entity_id: params.entityId,
        price: Number((legacy as any).price),
        currency: String((legacy as any).currency || "NGN").toUpperCase(),
        subscription_type: "monthly",
        is_active: true,
      };
    }
  }

  return null;
}
