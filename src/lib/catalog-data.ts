import { createClient } from "@supabase/supabase-js";

/**
 * Consistent formatter for price + payment period across all catalog & detail views.
 */
export function formatPriceTag(
  price: number | null | undefined,
  currency?: string | null,
  subscriptionType?: string | null
): string | undefined {
  const sub = (subscriptionType || "").toLowerCase();
  if (sub === "free") return "Free";

  const num = Number(price || 0);
  if (!Number.isFinite(num) || num <= 0) return undefined;

  const curr = (currency || "NGN").toUpperCase();
  let period = "";
  if (sub === "monthly") period = "/mo";
  else if (sub === "yearly") period = "/yr";
  else if (sub === "weekly") period = "/wk";
  else if (sub === "one-time" || sub === "once" || sub === "onetime") period = "/once";

  return `${curr} ${num.toLocaleString()}${period}`;
}

export interface LiveCatalogStats {
  programPaidCounts: Record<number, number>;
  skillPaidCounts: Record<number, number>;
  totalStudents: number;
}

/**
 * Server-only aggregate reader for live slot counts and student totals.
 * Uses service role strictly to count paid/active enrollments without exposing any PII.
 */
export async function getLiveCatalogStats(): Promise<LiveCatalogStats> {
  const empty: LiveCatalogStats = {
    programPaidCounts: {},
    skillPaidCounts: {},
    totalStudents: 0,
  };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!url || !service) return empty;

  try {
    const admin = createClient(url, service, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const [{ data: rows }, { count: studentCount }] = await Promise.all([
      admin
        .from("enrollments")
        .select("program_id, skill_id")
        .or("payment_status.eq.paid,status.in.(active,paid,registered)"),
      admin
        .from("profiles")
        .select("*", { count: "exact", head: true }),
    ]);

    const programPaidCounts: Record<number, number> = {};
    const skillPaidCounts: Record<number, number> = {};

    for (const r of (rows as Array<{ program_id: number | null; skill_id: number | null }>) || []) {
      if (r.program_id) {
        programPaidCounts[r.program_id] = (programPaidCounts[r.program_id] || 0) + 1;
      }
      if (r.skill_id) {
        skillPaidCounts[r.skill_id] = (skillPaidCounts[r.skill_id] || 0) + 1;
      }
    }

    return {
      programPaidCounts,
      skillPaidCounts,
      totalStudents: studentCount || 0,
    };
  } catch (err) {
    console.warn("getLiveCatalogStats failed:", err);
    return empty;
  }
}
