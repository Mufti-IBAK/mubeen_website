import type { Metadata } from "next";
import { supabase } from "@/lib/supabaseClient";
import { ProgramCard, Program } from "@/components/ProgramCard";
import { formatPriceTag, getLiveCatalogStats } from "@/lib/catalog-data";
import { pickPreferredPlan, type PricingPlanRow } from "@/lib/subscription-utils";
import React from "react";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Skill-Up Programs",
  description:
    "Discover practical skill-up courses and workshops at Mubeen Academy.",
};

async function ProgramsPage(): Promise<React.JSX.Element> {
  let programs: (Program & { price_start?: string })[] = [];
  let fetchError = false;

  try {
    const { data, error } = await supabase
      .from("skills")
      .select("*")
      .order("is_flagship", { ascending: false });

    if (error) throw error;

    // Unified Pricing Check (active pricing_plans only, multi-plan safe)
    const { data: plans } = await supabase
      .from("pricing_plans")
      .select("id, entity_type, entity_id, price, currency, subscription_type, is_active")
      .eq("entity_type", "skill")
      .eq("is_active", true);

    const grouped: Record<number, PricingPlanRow[]> = {};
    for (const p of ((plans as any[]) || []) as PricingPlanRow[]) {
      if (String(p.subscription_type || '').toLowerCase() !== 'free' && Number(p.price || 0) <= 0) continue;
      (grouped[p.entity_id] ||= []).push(p);
    }

    // Fetch live slot counts via server-only aggregate helper
    const liveStats = await getLiveCatalogStats();

    programs = ((data || []) as any[]).map((s) => {
      const picked = pickPreferredPlan(grouped[s.id] || []);
      return {
        ...s,
        paid_count: liveStats.skillPaidCounts[s.id] || 0,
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
          <h1 className="text-4xl font-extrabold md:text-5xl">Skill Up</h1>
          <p className="max-w-2xl mx-auto mt-3 text-[hsl(var(--muted-foreground))]">
            Master new skills with our specialized courses.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-8">
          {programs.map((program: Program) => (
            <div key={program.id} className="w-full md:w-[45%] lg:w-[30%]">
              <ProgramCard program={program} basePath="/skill-up" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default ProgramsPage;
