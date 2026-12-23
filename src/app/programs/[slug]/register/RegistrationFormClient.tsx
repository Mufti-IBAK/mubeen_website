"use client";

import React, { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { FormRenderer } from "@/components/form-builder/FormRenderer";
import {
  formatPeriodLabel,
  isFreeSubscription,
} from "@/lib/subscription-utils";

type Program = {
  id: number;
  title: string;
  slug: string;
  description?: string;
};

export default function RegistrationFormClient({
  program,
}: {
  program: Program;
}) {
  const [authed, setAuthed] = useState(false);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [isFreeSuccess, setIsFreeSuccess] = useState(false);
  const [schema, setSchema] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [plans, setPlans] = useState<any[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<any>(null);

  useEffect(() => {
    (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        window.location.href = `/login?next=${encodeURIComponent(
          `/programs/${program.slug}/register`
        )}`;
        return;
      }
      setAuthed(true);

      // Load active pricing plans only (prevents deleted/inactive plans from appearing)
      const { data: plansData } = await supabase
        .from("pricing_plans")
        .select("id, price, currency, subscription_type, is_active")
        .eq("entity_type", "program")
        .eq("entity_id", program.id)
        .eq("is_active", true)
        .order("id", { ascending: true });

      const activePlans = (plansData || []) as any[];
      setPlans(activePlans);
      if (activePlans.length > 0) setSelectedPlan(activePlans[0]);

      // Load admin-built Individual form schema
      const { data } = await supabase
        .from("program_forms")
        .select("schema")
        .eq("program_id", program.id)
        .eq("form_type", "individual")
        .maybeSingle();
      setSchema((data as any)?.schema || null);
      setLoading(false);
    })();
  }, [program.id, program.slug]);

  const saveForm = async (vals: Record<string, unknown>) => {
    try {
      setMessage("");
      const { data: s } = await supabase.auth.getSession();
      const token = s.session?.access_token;
      const res = await fetch("/api/enrollment/create", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          program_id: program.id,
          plan_id: selectedPlan?.id,
          form_data: vals,
          subscription_type: selectedPlan?.subscription_type,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.id)
        throw new Error(json?.error || "Failed to save");
      setIsFreeSuccess(
        Boolean(
          json.is_free ||
            (selectedPlan &&
              isFreeSubscription(
                selectedPlan.subscription_type,
                selectedPlan.price
              ))
        )
      );
      setSavedId(Number(json.id));
    } catch (e: any) {
      setMessage(e?.message || "Failed to save");
    }
  };

  if (!authed || loading)
    return (
      <div className="min-h-screen bg-[hsl(var(--background))] py-12 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="card p-8 text-center text-[hsl(var(--muted-foreground))]">
            Loading…
          </div>
        </div>
      </div>
    );

  if (savedId && isFreeSuccess) {
    return (
      <div className="min-h-screen bg-[hsl(var(--background))] py-16 px-4">
        <div className="max-w-xl mx-auto">
          <div className="card border border-emerald-500/30 p-8 text-center space-y-5 shadow-lg">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <svg
                className="w-9 h-9"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[hsl(var(--foreground))]">
              Registration Successful!
            </h2>
            <p className="text-sm sm:text-base text-[hsl(var(--muted-foreground))]">
              Your free registration for{" "}
              <strong className="text-[hsl(var(--foreground))]">
                {program.title}
              </strong>{" "}
              is confirmed and your spot is now active. No payment is required.
            </p>
            <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--muted))]/60 p-4 text-sm space-y-2 text-left">
              <p className="font-semibold text-[hsl(var(--foreground))]">
                Need updates or assistance? Contact Mubeen Academy:
              </p>
              <p>
                <span className="text-[hsl(var(--muted-foreground))]">
                  Email:{" "}
                </span>
                <a
                  href="mailto:mubeenacademy001@gmail.com"
                  className="text-[hsl(var(--primary))] font-medium hover:underline"
                >
                  mubeenacademy001@gmail.com
                </a>
              </p>
              <p>
                <span className="text-[hsl(var(--muted-foreground))]">
                  WhatsApp:{" "}
                </span>
                <a
                  href="https://wa.me/2349037167552"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
                >
                  09037167552
                </a>
              </p>
              <p className="text-xs text-[hsl(var(--muted-foreground))] pt-1">
                Enrollment ID: #{savedId}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 justify-center pt-2">
              <a
                href="/dashboard/registrations"
                className="btn-primary px-6 py-2.5"
              >
                Go to My Registrations
              </a>
              <a
                href={`/programs/${program.slug}`}
                className="btn-outline px-6 py-2.5"
              >
                Back to Program
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (savedId) {
    return (
      <div className="min-h-screen bg-[hsl(var(--background))] py-12 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="card p-8 text-center space-y-4">
            <h2 className="text-2xl font-bold">Form saved</h2>
            <p className="text-[hsl(var(--muted-foreground))]">
              Your registration data has been saved. Proceed to payment to
              complete your enrollment, or pay later from your dashboard.
            </p>
            <div className="flex flex-wrap gap-3 justify-center">
              <a href={`/programs/${program.slug}`} className="btn-outline">
                Back
              </a>
              <a
                href={`/payment?program=${program.id}&enrollment_id=${savedId}`}
                className="btn-primary"
              >
                Proceed to Payment
              </a>
              <a href="/dashboard" className="btn-outline">
                Pay later
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isSelectedFree =
    selectedPlan &&
    isFreeSubscription(selectedPlan.subscription_type, selectedPlan.price);

  return (
    <div className="min-h-screen bg-[hsl(var(--background))] py-12 px-4">
      <div className="max-w-2xl mx-auto">
        <div className="card p-6 sm:p-8 space-y-4">
          <h2 className="text-2xl font-bold">Register for {program.title}</h2>
          {program.description && (
            <p className="text-[hsl(var(--muted-foreground))]">
              {program.description}
            </p>
          )}

          {plans.length > 0 && (
            <div className="bg-[hsl(var(--muted))] p-4 rounded-lg border border-[hsl(var(--border))] my-4 space-y-2">
              <h3 className="text-sm font-semibold text-[hsl(var(--foreground))]">
                {plans.length > 1 ? "Choose Pricing Plan:" : "Program Fee:"}
              </h3>
              <div className="flex flex-wrap gap-3">
                {plans.map((p, idx) => {
                  const free = isFreeSubscription(p.subscription_type, p.price);
                  return (
                    <label
                      key={p.id ?? idx}
                      className={`flex-1 min-w-[140px] cursor-pointer rounded-md border p-3 transition-all ${
                        selectedPlan?.id === p.id
                          ? "border-[hsl(var(--primary))] bg-[hsl(var(--card))] shadow-sm ring-1 ring-[hsl(var(--primary))]"
                          : "border-[hsl(var(--border))] bg-[hsl(var(--card))]/50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="plan"
                        className="hidden"
                        checked={selectedPlan?.id === p.id}
                        onChange={() => setSelectedPlan(p)}
                      />
                      <div className="text-xs font-bold uppercase text-[hsl(var(--muted-foreground))]">
                        {formatPeriodLabel(p.subscription_type)}
                      </div>
                      <div
                        className={`text-lg font-bold ${
                          free ? "text-emerald-600 dark:text-emerald-400" : ""
                        }`}
                      >
                        {free
                          ? "Free"
                          : `${p.currency} ${Number(p.price).toLocaleString()}`}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {schema ? (
            <FormRenderer
              schema={schema}
              onSubmit={saveForm}
              submitLabel={
                isSelectedFree
                  ? "Complete Free Registration"
                  : "Save & Proceed"
              }
            />
          ) : (
            <p className="text-[hsl(var(--muted-foreground))]">
              Form not available yet. Please contact admin.
            </p>
          )}
          {message && <p className="text-sm text-red-600">{message}</p>}
        </div>
      </div>
    </div>
  );
}
