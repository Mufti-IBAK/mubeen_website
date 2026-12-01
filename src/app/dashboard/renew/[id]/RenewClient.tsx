"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import {
  calculateNextExpiry,
  formatPeriodLabel,
  isRecurringSubscription,
  normalizeSubscriptionType,
  pickPreferredPlan,
  type PricingPlanRow,
} from "@/lib/subscription-utils";
import PaymentCheckoutActions from "@/components/payment/PaymentCheckoutActions";

export default function RenewCheckout() {
  const { id } = useParams();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [enrollment, setEnrollment] = useState<any>(null);
  const [entityTitle, setEntityTitle] = useState<string>("");
  const [programStartDate, setProgramStartDate] = useState<string | null>(null);
  const [recurringPlan, setRecurringPlan] = useState<PricingPlanRow | null>(null);
  const [oneTimePlan, setOneTimePlan] = useState<PricingPlanRow | null>(null);
  const [selectedMode, setSelectedMode] = useState<"recurring" | "one-time">(
    "recurring"
  );

  useEffect(() => {
    async function init() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          router.push("/login?next=/dashboard/renew/" + id);
          return;
        }

        const { data: enroll } = await supabase
          .from("enrollments")
          .select("*")
          .eq("id", id)
          .maybeSingle();

        if (!enroll || (enroll.user_id && enroll.user_id !== user.id)) {
          throw new Error("Enrollment not found");
        }
        setEnrollment(enroll);

        const entity_type: "program" | "skill" = enroll.program_id
          ? "program"
          : "skill";
        const entity_id = Number(enroll.program_id || enroll.skill_id);

        if (entity_type === "program") {
          const { data: prog } = await supabase
            .from("programs")
            .select("title, start_date")
            .eq("id", entity_id)
            .maybeSingle();
          setEntityTitle(
            prog?.title || enroll.program_title || "Program Enrollment"
          );
          setProgramStartDate(prog?.start_date || null);
        } else {
          const { data: skill } = await supabase
            .from("skills")
            .select("title, start_date")
            .eq("id", entity_id)
            .maybeSingle();
          setEntityTitle(
            skill?.title || enroll.program_title || "Skill Up Course"
          );
          setProgramStartDate(skill?.start_date || null);
        }

        // Load ALL active plans for this entity (multi-plan safe — never .single())
        const { data: planRows } = await supabase
          .from("pricing_plans")
          .select(
            "id, entity_type, entity_id, price, currency, subscription_type, is_active"
          )
          .eq("entity_type", entity_type)
          .eq("entity_id", entity_id)
          .order("id", { ascending: true });

        const allPlans: PricingPlanRow[] = ((planRows as any[]) || []).map(
          (r) => ({
            id: Number(r.id),
            entity_type: r.entity_type,
            entity_id: Number(r.entity_id),
            price: Number(r.price || 0),
            currency: String(r.currency || "NGN").toUpperCase(),
            subscription_type: normalizeSubscriptionType(r.subscription_type),
            is_active: r.is_active !== false,
          })
        );

        const activePlans = allPlans.filter((p) => p.is_active !== false);
        const pool = activePlans.length > 0 ? activePlans : allPlans;

        const recurringOnly = pool.filter((p) =>
          isRecurringSubscription(p.subscription_type)
        );
        const matchedRecurring = pickPreferredPlan(recurringOnly, {
          planId: enroll.plan_id,
          subscriptionType: enroll.subscription_type,
        });
        const matchedOneTime =
          pool.find(
            (p) =>
              normalizeSubscriptionType(p.subscription_type) === "one-time" &&
              p.price > 0
          ) || null;

        if (!matchedRecurring && !matchedOneTime) {
          throw new Error(
            "No active renewal plan is configured for this program."
          );
        }

        setRecurringPlan(matchedRecurring);
        setOneTimePlan(matchedOneTime);
        setSelectedMode(matchedRecurring ? "recurring" : "one-time");
      } catch (e: any) {
        setError(e.message || "Could not load subscription details.");
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [id, router]);

  const activePlan = useMemo(() => {
    if (selectedMode === "one-time" && oneTimePlan) return oneTimePlan;
    return recurringPlan || oneTimePlan;
  }, [selectedMode, recurringPlan, oneTimePlan]);

  const nextExpiryPreview = useMemo(() => {
    if (!activePlan || !enrollment) return null;
    if (!isRecurringSubscription(activePlan.subscription_type)) return null;
    return calculateNextExpiry({
      subscriptionType: activePlan.subscription_type,
      programStartDate,
      currentExpiresAt: enrollment.expires_at,
      isRenewal: true,
    });
  }, [activePlan, enrollment, programStartDate]);

  if (loading) {
    return (
      <div className="p-12 text-center text-[hsl(var(--muted-foreground))]">
        Loading Subscription Details…
      </div>
    );
  }

  if (error || !enrollment || !activePlan) {
    return (
      <div className="container-page py-20 max-w-xl mx-auto text-center space-y-4">
        <p className="text-rose-600 font-medium">
          {error || "Unable to load renewal plan."}
        </p>
        <Link href="/dashboard/registrations" className="btn-outline inline-block">
          Back to My Registrations
        </Link>
      </div>
    );
  }

  const alreadyOneTime =
    !isRecurringSubscription(enrollment.subscription_type) &&
    enrollment.payment_status === "paid";

  if (alreadyOneTime) {
    return (
      <div className="container-page py-20 max-w-xl mx-auto text-center space-y-4">
        <div className="card p-8 space-y-3">
          <h2 className="text-2xl font-bold text-emerald-600">
            Paid in Full (One-Time)
          </h2>
          <p className="text-sm text-[hsl(var(--muted-foreground))]">
            Your enrollment in <strong>{entityTitle}</strong> is already paid in
            full and does not require renewal.
          </p>
          <Link
            href="/dashboard/registrations"
            className="btn-primary inline-block mt-2"
          >
            Back to My Registrations
          </Link>
        </div>
      </div>
    );
  }

  const kind: "program" | "skill" = enrollment.program_id ? "program" : "skill";

  return (
    <div className="container-page py-16 px-4 max-w-2xl mx-auto space-y-6">
      <div className="card shadow-xl border-t-4 border-[hsl(var(--primary))]">
        <div className="card-body space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold font-heading text-[hsl(var(--foreground))]">
              Renew Subscription
            </h1>
            <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
              {entityTitle}
            </p>
          </div>

          {/* Dual Option Picker: Renew Recurring vs Upgrade to One-Time Full Payment */}
          {recurringPlan && oneTimePlan && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
                Choose Renewal Option
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedMode("recurring")}
                  className={`text-left rounded-xl border-2 p-4 transition-all ${
                    selectedMode === "recurring"
                      ? "border-[hsl(var(--primary))] bg-[hsl(var(--primary))]/5"
                      : "border-[hsl(var(--border))] hover:border-[hsl(var(--primary))]/40"
                  }`}
                >
                  <div className="text-xs font-semibold uppercase text-[hsl(var(--primary))]">
                    {formatPeriodLabel(recurringPlan.subscription_type)} Renewal
                  </div>
                  <div className="text-lg font-extrabold mt-1">
                    {recurringPlan.currency}{" "}
                    {recurringPlan.price.toLocaleString()}
                  </div>
                  <div className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
                    Extends access for 1{" "}
                    {recurringPlan.subscription_type.replace("ly", "")}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedMode("one-time")}
                  className={`text-left rounded-xl border-2 p-4 transition-all ${
                    selectedMode === "one-time"
                      ? "border-emerald-500 bg-emerald-500/10"
                      : "border-[hsl(var(--border))] hover:border-emerald-500/40"
                  }`}
                >
                  <div className="text-xs font-semibold uppercase text-emerald-600 dark:text-emerald-400">
                    One-Time Full Payment
                  </div>
                  <div className="text-lg font-extrabold mt-1">
                    {oneTimePlan.currency} {oneTimePlan.price.toLocaleString()}
                  </div>
                  <div className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
                    Pay once in full — no future renewals
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Billing Period Summary */}
          <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--muted))]/50 p-4 space-y-2.5 text-sm">
            {programStartDate && (
              <div className="flex justify-between">
                <span className="text-[hsl(var(--muted-foreground))]">
                  Program Start Date:
                </span>
                <span className="font-medium">
                  {new Date(programStartDate).toLocaleDateString()}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-[hsl(var(--muted-foreground))]">
                Current Expiry:
              </span>
              <span className="font-medium">
                {enrollment.expires_at
                  ? new Date(enrollment.expires_at).toLocaleDateString()
                  : "Not set"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[hsl(var(--muted-foreground))]">
                New Access Period:
              </span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {selectedMode === "one-time"
                  ? "Full Program Access (No Expiry)"
                  : nextExpiryPreview
                  ? `Active until ${new Date(nextExpiryPreview).toLocaleDateString()}`
                  : formatPeriodLabel(activePlan.subscription_type)}
              </span>
            </div>
            <div className="flex justify-between text-base font-bold pt-2 border-t border-[hsl(var(--border))]">
              <span>Amount to Pay:</span>
              <span className="text-[hsl(var(--primary))]">
                {activePlan.currency} {activePlan.price.toLocaleString()}
              </span>
            </div>
          </div>

          {/* Reload-Proof Cowrywise Bank Transfer + Card Checkout */}
          <PaymentCheckoutActions
            key={`${activePlan.id}-${selectedMode}`}
            full_name={enrollment.user_name || "Student"}
            email={enrollment.user_email || ""}
            kind={kind}
            program_id={enrollment.program_id || undefined}
            skill_id={enrollment.skill_id || undefined}
            plan_id={activePlan.id}
            subscription_type={activePlan.subscription_type}
            is_renewal={true}
            amount={String(activePlan.price)}
            currency={activePlan.currency}
            enrollment_id={String(enrollment.id)}
          />
        </div>
      </div>
    </div>
  );
}
