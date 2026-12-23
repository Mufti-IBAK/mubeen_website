"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useLiveSync } from "@/hooks/useLiveSync";
import {
  formatPeriodLabel,
  isFreeSubscription,
  isRecurringSubscription,
  normalizeSubscriptionType,
  pickPreferredPlan,
} from "@/lib/subscription-utils";

type Program = { id: number; title: string; slug?: string | null };
type Skill = { id: number; title: string; slug?: string | null };

type Plan = {
  entity_type: "program" | "skill";
  entity_id: number;
  id: number;
  price: number;
  currency: string;
  subscription_type: string;
};

type PlanChoice = { value: string; label: string; planId: number };

type PaymentKind = "program" | "skill" | "donation" | "other";

type FormState = {
  full_name: string;
  email: string;
  selection: string; // program:<id> | skill:<id> | donation | other
  kind: PaymentKind;
  program_id?: number | null;
  skill_id?: number | null;
  plan_choice?: string; // individual | family:<n>
  amount: string;
  currency: string;
  description?: string;
};

type PendingSe = {
  id: number;
  program_id: number | null;
  skill_id?: number | null;
  program_title: string | null; // or Title
  status: string | null;
  type: string | null;
  created_at: string;
};

export default function PaymentClient() {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [pendingSe, setPendingSe] = useState<PendingSe[]>([]);
  const [selectedSeId, setSelectedSeId] = useState<number | null>(null);
  const [form, setForm] = useState<FormState>({
    full_name: "",
    email: "",
    selection: "",
    kind: "program",
    program_id: undefined,
    skill_id: undefined,
    amount: "",
    currency: "NGN",
    description: "",
  });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [lockedSe, setLockedSe] = useState<number | null>(null);
  const [alreadyPaidId, setAlreadyPaidId] = useState<number | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<number | null>(null);

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      try {
        const { data: userRes } = await supabase.auth.getUser();
        const user = userRes.user;
        if (!user) {
          window.location.href = `/login?next=${encodeURIComponent(
            "/payment"
          )}`;
          return;
        }
        const { data: profileRow } = await supabase
          .from("profiles")
          .select("full_name,email")
          .eq("id", user.id)
          .maybeSingle();
        const params =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search)
            : new URLSearchParams();
        const preProgram = params.get("program") || params.get("program_id");
        const preSkill = params.get("skill") || params.get("skill_id");
        const se = params.get("se") || params.get("enrollment_id");

        let lockedProgramId: number | null = null;
        let lockedSkillId: number | null = null;
        if (se) {
          // Securely fetch enrollment and lock fields
          const res = await fetch(
            `/api/enrollment/by-id?id=${encodeURIComponent(se)}`,
            { cache: "no-store" }
          );
          const seRow = res.ok ? await res.json().catch(() => null) : null;
          if (seRow) {
            const enrollment_id = Number(se);
            if (
              seRow.payment_status === "paid" ||
              seRow.status === "active" ||
              seRow.status === "paid"
            ) {
              setAlreadyPaidId(enrollment_id);
              return;
            }
            // Quick live check in case the user just returned from their bank app
            try {
              const vRes = await fetch(
                `/api/payments/verify?id=${encodeURIComponent(se)}`,
                { cache: "no-store" }
              );
              const vJson = await vRes.json().catch(() => ({}));
              if (vRes.ok && vJson?.ok) {
                setAlreadyPaidId(enrollment_id);
                return;
              }
            } catch {}

            setLockedSe(enrollment_id);
            setSelectedSeId(enrollment_id);
            if (seRow.program_id) lockedProgramId = Number(seRow.program_id);
            if (seRow.skill_id) lockedSkillId = Number(seRow.skill_id);
            if (seRow.plan_id) setSelectedPlanId(Number(seRow.plan_id));

            // Derive amount from authoritative pricing_plans (multi-plan safe)
            let amount = seRow.amount as number | null;
            let currency = seRow.currency as string | null;

            if (!amount || Number(amount) === 0) {
              const eType = seRow.program_id ? "program" : seRow.skill_id ? "skill" : null;
              const eId = seRow.program_id || seRow.skill_id;
              if (eType && eId) {
                const { data: planRows } = await supabase
                  .from("pricing_plans")
                  .select("id, entity_type, entity_id, price, currency, subscription_type, is_active")
                  .eq("entity_type", eType)
                  .eq("entity_id", eId)
                  .order("id", { ascending: true });
                const picked = pickPreferredPlan((planRows as any[]) || [], {
                  planId: seRow.plan_id,
                  subscriptionType: seRow.subscription_type,
                });
                if (picked) {
                  amount = Number(picked.price || 0);
                  currency = picked.currency || "NGN";
                  setSelectedPlanId(picked.id);
                }
              }
            }

            setForm((f) => ({
              ...f,
              selection: seRow.program_id
                ? `program:${seRow.program_id}`
                : seRow.skill_id
                ? `skill:${seRow.skill_id}`
                : "",
              kind: seRow.program_id
                ? "program"
                : seRow.skill_id
                ? "skill"
                : f.kind,
              program_id: seRow.program_id,
              skill_id: seRow.skill_id,
              amount: amount ? String(amount) : f.amount,
              currency: currency || f.currency,
              full_name: seRow.user_name || f.full_name,
              email: seRow.user_email || f.email,
            }));
          }
        }

        setForm((f) => ({
          ...f,
          full_name:
            (profileRow as any)?.full_name ||
            user.user_metadata?.full_name ||
            f.full_name,
          email: (profileRow as any)?.email || user.email || f.email,
          ...(preProgram
            ? {
                selection: `program:${preProgram}`,
                kind: "program",
                program_id: Number(preProgram),
              }
            : {}),
          ...(preSkill
            ? {
                selection: `skill:${preSkill}`,
                kind: "skill",
                skill_id: Number(preSkill),
              }
            : {}),
        }));

        // Load pending enrollment rows for this user (unpaid registrations)
        const { data: seRows } = await supabase
          .from("enrollments")
          .select(
            "id, program_id, skill_id, description, created_at, status"
          )
          .eq("user_id", user.id)
          .eq("status", "pending")
          .order("created_at", { ascending: false });
        const pending = (seRows as PendingSe[] | null) ?? [];
        setPendingSe(pending);

        // Always load ALL programs, ALL skills, and ALL active pricing plans dynamically from Supabase
        const [{ data: allProgs }, { data: allSkills }, { data: allActivePlans }] =
          await Promise.all([
            supabase.from("programs").select("id, title, slug").order("title"),
            supabase.from("skills").select("id, title, slug").order("title"),
            supabase
              .from("pricing_plans")
              .select("id, entity_type, entity_id, price, currency, subscription_type, is_active")
              .eq("is_active", true)
              .order("id", { ascending: true }),
          ]);

        setPrograms((allProgs as Program[]) || []);
        setSkills((allSkills as Skill[]) || []);

        const combined: Plan[] = ((allActivePlans as any[]) || [])
          .filter(
            (r) =>
              r.is_active !== false &&
              (normalizeSubscriptionType(r.subscription_type) === "free" ||
                Number(r.price) > 0)
          )
          .map((r) => ({
            ...r,
            id: Number(r.id),
            entity_id: Number(r.entity_id),
            price: Number(r.price || 0),
            currency: r.currency || "NGN",
            subscription_type: normalizeSubscriptionType(r.subscription_type),
          }));
        setPlans(combined);
      } finally {
        setLoading(false);
      }
    };
    init();
  }, []);

  // Keep dropdown programs, skills, and active prices dynamically synced with DB on tab focus/return
  const refreshCatalog = useCallback(async () => {
    const [{ data: allProgs }, { data: allSkills }, { data: allActivePlans }] =
      await Promise.all([
        supabase.from("programs").select("id, title, slug").order("title"),
        supabase.from("skills").select("id, title, slug").order("title"),
        supabase
          .from("pricing_plans")
          .select("id, entity_type, entity_id, price, currency, subscription_type, is_active")
          .eq("is_active", true)
          .order("id", { ascending: true }),
      ]);
    if (allProgs) setPrograms(allProgs as Program[]);
    if (allSkills) setSkills(allSkills as Skill[]);
    if (allActivePlans) {
      setPlans(
        ((allActivePlans as any[]) || [])
          .filter(
            (r) =>
              r.is_active !== false &&
              (normalizeSubscriptionType(r.subscription_type) === "free" ||
                Number(r.price) > 0)
          )
          .map((r) => ({
            ...r,
            id: Number(r.id),
            entity_id: Number(r.entity_id),
            price: Number(r.price || 0),
            currency: r.currency || "NGN",
            subscription_type: normalizeSubscriptionType(r.subscription_type),
          }))
      );
    }
  }, []);

  useLiveSync(refreshCatalog);

  const programOptions = useMemo(
    () => programs.map((p) => ({ label: p.title, value: `program:${p.id}` })),
    [programs]
  );
  const skillOptions = useMemo(
    () => skills.map((s) => ({ label: s.title, value: `skill:${s.id}` })),
    [skills]
  );

  // Determine selected plan default - removed family logic
  // const availableChoices... removed as no longer relevant for simple pricing model

  const availablePlansForSelection = useMemo(() => {
    if (form.kind === "program" && form.program_id) {
      return plans.filter(
        (p) => p.entity_type === "program" && p.entity_id === form.program_id
      );
    }
    if (form.kind === "skill" && form.skill_id) {
      return plans.filter(
        (p) => p.entity_type === "skill" && p.entity_id === form.skill_id
      );
    }
    return [];
  }, [plans, form.kind, form.program_id, form.skill_id]);

  const selectedPlan = useMemo(() => {
    if (availablePlansForSelection.length === 0) return null;
    if (selectedPlanId) {
      const exact = availablePlansForSelection.find((p) => p.id === selectedPlanId);
      if (exact) return exact;
    }
    return pickPreferredPlan(availablePlansForSelection) as Plan | null;
  }, [availablePlansForSelection, selectedPlanId]);

  // Sync amount & selectedPlanId whenever selection or chosen plan changes
  useEffect(() => {
    if (selectedPlan) {
      if (selectedPlanId !== selectedPlan.id) {
        setSelectedPlanId(selectedPlan.id);
      }
      if (form.kind === "program" || form.kind === "skill") {
        setForm((f) => ({
          ...f,
          amount: String(selectedPlan.price),
          currency: selectedPlan.currency,
        }));
      }
    }
  }, [form.kind, selectedPlan, selectedPlanId]);

  const onSelectionChange = (value: string) => {
    if (value === "donation") {
      setSelectedSeId(null);
      setForm((f) => ({
        ...f,
        selection: value,
        kind: "donation",
        program_id: null,
        skill_id: null,
        amount: "",
        description: "",
      }));
    } else if (value === "other") {
      setSelectedSeId(null);
      setForm((f) => ({
        ...f,
        selection: value,
        kind: "other",
        program_id: null,
        skill_id: null,
        amount: "",
        description: "",
      }));
    } else if (value.startsWith("program:")) {
      const pid = Number(value.split(":")[1]);
      const match = pendingSe.find(
        (row) => row.program_id === pid
      );
      setSelectedSeId(match ? match.id : null);
      setSelectedPlanId(null);
      setForm((f) => ({
        ...f,
        selection: value,
        kind: "program",
        program_id: pid,
        skill_id: null,
        amount: "",
      }));
    } else if (value.startsWith("skill:")) {
      const sid = Number(value.split(":")[1]);
      const match = pendingSe.find(
        (row) => row.skill_id === sid
      );
      setSelectedSeId(match ? match.id : null);
      setSelectedPlanId(null);
      setForm((f) => ({
        ...f,
        selection: value,
        kind: "skill",
        skill_id: sid,
        program_id: null,
        amount: "",
      }));
    } else {
      setForm((f) => ({ ...f, selection: value }));
    }
  };

  const isSelectedPlanFree = Boolean(
    (form.kind === "program" || form.kind === "skill") &&
      selectedPlan &&
      isFreeSubscription(selectedPlan.subscription_type, selectedPlan.price)
  );

  const freeRegisterHref = useMemo(() => {
    if (form.kind === "program" && form.program_id) {
      const prog = programs.find((p) => p.id === form.program_id);
      return prog?.slug ? `/programs/${prog.slug}/register` : "/programs";
    }
    if (form.kind === "skill" && form.skill_id) {
      const sk = skills.find((s) => s.id === form.skill_id);
      return sk?.slug ? `/skill-up/${sk.slug}/register` : "/skill-up";
    }
    return "/programs";
  }, [form.kind, form.program_id, form.skill_id, programs, skills]);

  const canSubmit = useMemo(() => {
    if (!form.full_name || !form.email) return false;
    if (isSelectedPlanFree) return false;
    if (form.kind === "program") return !!form.program_id && Number(form.amount) > 0;
    if (form.kind === "skill") return !!form.skill_id && Number(form.amount) > 0;
    if (form.kind === "donation") return Number(form.amount) > 0;
    if (form.kind === "other")
      return Number(form.amount) > 0 && !!form.description?.trim();
    return false;
  }, [form, isSelectedPlanFree]);

  const handleSubmit: React.FormEventHandler<HTMLFormElement> = async (e) => {
    e.preventDefault();
    setMessage("");
    setSubmitting(true);
    try {
      const cur =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search)
          : new URLSearchParams();
      const seFromUrl = cur.get("se");
      const effectiveSe = selectedSeId ? String(selectedSeId) : seFromUrl;
      // Secure summary: POST to tokenizing endpoint which redirects to summary
      const formData = new FormData();
      formData.set("full_name", form.full_name);
      formData.set("email", form.email);
      formData.set("kind", form.kind);
      formData.set("amount", form.amount);
      formData.set("currency", form.currency);
      if (form.program_id) formData.set("program_id", String(form.program_id));
      if (form.skill_id) formData.set("skill_id", String(form.skill_id));
      if (selectedPlan?.id) formData.set("plan_id", String(selectedPlan.id));
      if (selectedPlan?.subscription_type) {
        formData.set("subscription_type", selectedPlan.subscription_type);
      }
      if (form.kind === "other" && form.description)
        formData.set("description", form.description);
      if (effectiveSe) formData.set("se", effectiveSe);
      const res = await fetch("/api/payment/summary/create", {
        method: "POST",
        body: formData,
      });
      if (res.redirected) {
        window.location.href = res.url;
      } else {
        const j = await res.json().catch(() => ({}));
        setMessage(j?.error || "Failed to prepare summary");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[hsl(var(--background))] px-6 py-24">
      <div className="container-page max-w-2xl">
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-extrabold">Make a Payment</h1>
          <p className="text-[hsl(var(--muted-foreground))] mt-1">
            Please select the exact program entry you registered for; the amount
            will be set automatically.
          </p>
        </div>

        {loading ? (
          <div className="card">
            <div className="card-body">Loading…</div>
          </div>
        ) : alreadyPaidId ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-[hsl(var(--card))] p-8 text-center shadow-lg space-y-4">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
              <svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h2 className="text-2xl font-extrabold text-[hsl(var(--foreground))]">
              Payment Successful!
            </h2>
            <p className="text-sm text-[hsl(var(--muted-foreground))]">
              Your payment for Enrollment #{alreadyPaidId} has been confirmed and your account is now active. A confirmation receipt has been sent to your email.
            </p>
            <div className="pt-2">
              <a
                href="/dashboard/registrations"
                className="btn-primary inline-block w-full py-3 font-semibold"
              >
                Go to My Registrations &amp; Classroom
              </a>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-4">
              <p className="text-sm text-[hsl(var(--muted-foreground))]">
                Instruction
              </p>
              <p className="text-[hsl(var(--foreground))]">
                Ensure the fields below match the program you registered for.
                These are locked for your security.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="full_name"
                  className="block text-sm font-medium"
                >
                  Full name
                </label>
                <input
                  id="full_name"
                  value={form.full_name}
                  onChange={(e) =>
                    setForm({ ...form, full_name: e.target.value })
                  }
                  className="input w-full"
                  disabled
                />
              </div>
              <div>
                <label htmlFor="email" className="block text-sm font-medium">
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="input w-full"
                  disabled
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="payment_for"
                className="block text-sm font-medium"
              >
                What are you paying for?
              </label>
              <select
                id="payment_for"
                value={form.selection}
                onChange={(e) => onSelectionChange(e.target.value)}
                className="input w-full"
                disabled={!!lockedSe}
              >
                <option value="" disabled>
                  Select an option
                </option>
                <optgroup label="Programs">
                  {programOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Skills">
                  {skillOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
                <option value="donation">Donations</option>
                <option value="other">Others</option>
              </select>
            </div>
            {form.kind === "other" && (
              <div>
                <label
                  htmlFor="description"
                  className="block text-sm font-medium"
                >
                  Description
                </label>
                <input
                  id="description"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  className="input w-full"
                  placeholder="Describe what this payment is for"
                />
              </div>
            )}
            {/* Dual Plan Picker when program/skill supports both Recurring + One-Time */}
            {availablePlansForSelection.length > 1 && (
              <div className="space-y-2">
                <label className="block text-sm font-medium">
                  Choose Payment Option
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {availablePlansForSelection.map((plan) => {
                    const isSelected = selectedPlan?.id === plan.id;
                    const isRecurring = isRecurringSubscription(
                      plan.subscription_type
                    );
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setSelectedPlanId(plan.id)}
                        className={`text-left rounded-xl border-2 p-4 transition-all ${
                          isSelected
                            ? "border-[hsl(var(--primary))] bg-[hsl(var(--primary))]/5"
                            : "border-[hsl(var(--border))] bg-[hsl(var(--card))] hover:border-[hsl(var(--primary))]/40"
                        }`}
                      >
                        <div className="text-xs font-semibold uppercase tracking-wider text-[hsl(var(--primary))]">
                          {formatPeriodLabel(plan.subscription_type)}
                        </div>
                        <div className="text-lg font-extrabold mt-1">
                          {plan.currency} {plan.price.toLocaleString()}
                        </div>
                        <div className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
                          {isRecurring
                            ? `Billed ${plan.subscription_type} (from program start date)`
                            : "Pay once in full — no renewals needed"}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {isSelectedPlanFree && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm space-y-2">
                <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                  This program is Free — no payment is required!
                </p>
                <p className="text-[hsl(var(--muted-foreground))]">
                  Simply complete the registration form to activate your enrollment immediately.
                </p>
                <a
                  href={freeRegisterHref}
                  className="btn-primary inline-block !py-2 !px-4 text-xs"
                >
                  Go to Free Registration Form
                </a>
              </div>
            )}

            <div>
              <label htmlFor="amount" className="block text-sm font-medium">
                Amount
              </label>
              <div className="flex gap-2">
                <input
                  id="amount"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="input w-full"
                  placeholder="0.00"
                  disabled={
                    form.kind === "program" ||
                    form.kind === "skill" ||
                    !!lockedSe
                  }
                />
                <input
                  id="currency"
                  value={form.currency}
                  onChange={(e) =>
                    setForm({ ...form, currency: e.target.value })
                  }
                  className="input w-28"
                  disabled={!!lockedSe}
                />
              </div>
              {(form.kind === "program" || form.kind === "skill") &&
                (selectedPlan || lockedSe) && (
                  <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
                    Automatically set from registration
                    {selectedPlan?.subscription_type && selectedPlan.subscription_type !== 'once' && (
                      <span> ({selectedPlan.subscription_type})</span>
                    )}
                    .
                  </p>
                )}
            </div>

            {message && <p className="text-red-600 text-sm">{message}</p>}

            <button
              type="submit"
              disabled={!canSubmit || submitting}
              className="btn-primary w-full"
            >
              {submitting ? "Please wait…" : "Complete Payment"}
            </button>

            <p className="text-xs text-[hsl(var(--muted-foreground))]">
              Need help?{" "}
              <a
                className="text-[hsl(var(--primary))] font-medium"
                href="mailto:mubeenacademy001@gmail.com"
              >
                Contact support
              </a>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
