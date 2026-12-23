import type { Metadata } from "next";
import { supabase } from "@/lib/supabaseClient";
import { ProgramCard, Program } from "@/components/ProgramCard";
import { formatPriceTag, getLiveCatalogStats } from "@/lib/catalog-data";
import { pickPreferredPlan, type PricingPlanRow } from "@/lib/subscription-utils";
import React from "react";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Programs",
  description:
    "Explore Mubeen Academy's structured online Quran and Islamic Studies programs.",
};

async function ProgramsPage(): Promise<React.JSX.Element> {
  let programs: (Program & { price_start?: string })[] = [];
  let fetchError = false;

  try {
    const { data, error } = await supabase
      .from("programs")
      .select("*")
      .order("is_flagship", { ascending: false });

    if (error) throw error;

    // Unified Pricing Check (active pricing_plans only, multi-plan safe)
    const { data: plans } = await supabase
      .from("pricing_plans")
      .select("id, entity_type, entity_id, price, currency, subscription_type, is_active")
      .eq("entity_type", "program")
      .eq("is_active", true);

    const grouped: Record<number, PricingPlanRow[]> = {};
    for (const p of ((plans as any[]) || []) as PricingPlanRow[]) {
      if (String(p.subscription_type || '').toLowerCase() !== 'free' && Number(p.price || 0) <= 0) continue;
      (grouped[p.entity_id] ||= []).push(p);
    }

    // Fetch live slot counts via server-only aggregate helper (bypasses anon RLS without exposing PII)
    const liveStats = await getLiveCatalogStats();

    programs = ((data || []) as Program[]).map((p) => {
      const picked = pickPreferredPlan(grouped[p.id] || []);
      return {
        ...p,
        paid_count: liveStats.programPaidCounts[p.id] || 0,
        price_start: picked
          ? formatPriceTag(picked.price, picked.currency, picked.subscription_type)
          : undefined,
      };
    });
  } catch (error: any) {
    fetchError = true;
    // Log error server-side but don't crash
    console.warn("Programs fetch failed:", error?.message);
  }

  if (fetchError) {
    return (
      <div className="bg-brand-bg">
        <div className="container px-6 py-20 mx-auto text-center">
          <h1 className="text-4xl font-bold text-brand-dark">
            Something Went Wrong
          </h1>
          <p className="mt-4 text-lg text-brand-dark/70">
            We couldn&apos;t load the programs at this time. Please try again
            later.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-16 bg-[hsl(var(--background))]">
      <div className="container-page py-16">
        <div className="mb-10 text-center">
          <h1 className="text-4xl font-extrabold md:text-5xl">All Programs</h1>
          <p className="max-w-2xl mx-auto mt-3 text-[hsl(var(--muted-foreground))]">
            Explore courses designed to nurture knowledge and character.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-8">
          {programs.map((program: Program) => (
            <div key={program.id} className="w-full md:w-[45%] lg:w-[30%]">
              <ProgramCard program={program} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default ProgramsPage;
