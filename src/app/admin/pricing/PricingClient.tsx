"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { useLiveSync } from "@/hooks/useLiveSync";
import {
  isRecurringSubscription,
  normalizeSubscriptionType,
} from "@/lib/subscription-utils";

type PricingItem = {
  entity_type: "program" | "skill";
  entity_id: number;
  title: string;
  start_date?: string | null;
  price: string;
  currency: string;
  subscription_type: string;
  enable_one_time: boolean;
  one_time_price: string;
};

export function PricingClient() {
  const router = useRouter();
  const [items, setItems] = useState<PricingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: progs }, { data: skills }, { data: prices }] =
      await Promise.all([
        supabase.from("programs").select("id, title, start_date").order("title"),
        supabase.from("skills").select("id, title, start_date").order("title"),
        supabase.from("pricing_plans").select("*").order("id", { ascending: true }),
      ]);

    const grouped = new Map<string, any[]>();
    (prices || []).forEach((p: any) => {
      const k = `${p.entity_type}_${p.entity_id}`;
      const list = grouped.get(k) || [];
      list.push(p);
      grouped.set(k, list);
    });

    const buildRow = (
      entity_type: "program" | "skill",
      row: { id: number; title: string; start_date?: string | null }
    ): PricingItem => {
      const all = grouped.get(`${entity_type}_${row.id}`) || [];
      const active = all.filter((p) => p.is_active !== false);
      const pool = active.length > 0 ? active : all;

      const recurring = pool.find((p) =>
        isRecurringSubscription(p.subscription_type)
      );
      const oneTime = pool.find(
        (p) => normalizeSubscriptionType(p.subscription_type) === "one-time"
      );

      if (recurring) {
        return {
          entity_type,
          entity_id: row.id,
          title: row.title,
          start_date: row.start_date,
          price: String(recurring.price ?? ""),
          currency: recurring.currency || "NGN",
          subscription_type: normalizeSubscriptionType(
            recurring.subscription_type
          ),
          enable_one_time: Boolean(oneTime && Number(oneTime.price) > 0),
          one_time_price: oneTime ? String(oneTime.price ?? "") : "",
        };
      }

      if (oneTime) {
        return {
          entity_type,
          entity_id: row.id,
          title: row.title,
          start_date: row.start_date,
          price: String(oneTime.price ?? ""),
          currency: oneTime.currency || "NGN",
          subscription_type: "one-time",
          enable_one_time: false,
          one_time_price: "",
        };
      }

      const freePlan = pool.find(
        (p) => normalizeSubscriptionType(p.subscription_type) === "free"
      );
      if (freePlan) {
        return {
          entity_type,
          entity_id: row.id,
          title: row.title,
          start_date: row.start_date,
          price: "0",
          currency: freePlan.currency || "NGN",
          subscription_type: "free",
          enable_one_time: false,
          one_time_price: "",
        };
      }

      return {
        entity_type,
        entity_id: row.id,
        title: row.title,
        start_date: row.start_date,
        price: "",
        currency: "NGN",
        subscription_type: "monthly",
        enable_one_time: false,
        one_time_price: "",
      };
    };

    const combined: PricingItem[] = [
      ...((progs as any[]) || []).map((p) => buildRow("program", p)),
      ...((skills as any[]) || []).map((s) => buildRow("skill", s)),
    ];

    setItems(combined);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useLiveSync(load);

  const savePrice = async (item: PricingItem) => {
    const key = `${item.entity_type}-${item.entity_id}`;
    setUpdatingKey(key);
    setMessage("");

    try {
      const { data: s } = await supabase.auth.getSession();
      const token = s.session?.access_token;

      if (
        isRecurringSubscription(item.subscription_type) &&
        item.enable_one_time &&
        (!item.one_time_price || Number(item.one_time_price) <= 0)
      ) {
        alert("Please enter a valid One-Time Full Payment price (greater than 0).");
        setUpdatingKey(null);
        return;
      }

      const isFree = item.subscription_type === "free";
      const payload = {
        entity_type: item.entity_type,
        entity_id: item.entity_id,
        price: isFree ? 0 : Number(item.price),
        currency: item.currency,
        subscription_type: item.subscription_type || "monthly",
        enable_one_time:
          !isFree &&
          isRecurringSubscription(item.subscription_type) &&
          item.enable_one_time,
        one_time_price:
          !isFree &&
          isRecurringSubscription(item.subscription_type) &&
          item.enable_one_time
            ? Number(item.one_time_price)
            : 0,
      };

      const res = await fetch("/api/admin/pricing/update", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Failed");

      setMessage(`Saved pricing for ${item.title}`);
      router.refresh();
      setTimeout(() => setMessage(""), 3500);
    } catch (e: any) {
      alert(`Error saving ${item.title}: ${e.message}`);
    } finally {
      setUpdatingKey(null);
    }
  };

  const updateItem = (index: number, patch: Partial<PricingItem>) => {
    setItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-[hsl(var(--muted-foreground))]">
        Loading Global Pricing…
      </div>
    );
  }

  return (
    <div className="card">
      <div className="card-body overflow-x-auto space-y-4">
        <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--muted))]/50 p-4 text-sm text-[hsl(var(--muted-foreground))]">
          <strong className="text-[hsl(var(--foreground))]">
            Dual Pricing &amp; Billing Periods:
          </strong>{" "}
          For any Weekly, Monthly, or Yearly program, you can also enable an optional{" "}
          <strong>One-Time Full Payment</strong> price so students can choose between paying per period or paying once in full. Recurring periods automatically anchor to each program&apos;s <strong>Start Date</strong>.
        </div>

        {message && (
          <div className="p-3 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded-lg text-sm font-medium">
            {message}
          </div>
        )}

        <table className="table-auto w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))]">
              <th className="p-3">Type</th>
              <th className="p-3">Program / Skill</th>
              <th className="p-3">Primary Price</th>
              <th className="p-3">Currency</th>
              <th className="p-3">Primary Period</th>
              <th className="p-3">Optional One-Time Full Pay</th>
              <th className="p-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[hsl(var(--border))]">
            {items.map((item, idx) => {
              const key = `${item.entity_type}-${item.entity_id}`;
              const isRecurring = isRecurringSubscription(item.subscription_type);
              return (
                <tr key={key} className="hover:bg-[hsl(var(--muted))]/40">
                  <td className="p-3">
                    <span
                      className={`badge ${
                        item.entity_type === "program"
                          ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                          : "bg-purple-500/15 text-purple-700 dark:text-purple-300"
                      }`}
                    >
                      {item.entity_type}
                    </span>
                  </td>
                  <td className="p-3">
                    <div className="font-semibold text-[hsl(var(--foreground))]">
                      {item.title}
                    </div>
                    <div className="text-xs text-[hsl(var(--muted-foreground))]">
                      Start Date: {item.start_date || "Not set (uses payment date)"}
                    </div>
                  </td>
                  <td className="p-3">
                    <input
                      type="number"
                      min="0"
                      className="input w-28 disabled:opacity-50"
                      placeholder={item.subscription_type === "free" ? "Free" : "0.00"}
                      value={item.subscription_type === "free" ? "0" : item.price}
                      disabled={item.subscription_type === "free"}
                      onChange={(e) => updateItem(idx, { price: e.target.value })}
                    />
                  </td>
                  <td className="p-3">
                    <select
                      className="input w-24"
                      value={item.currency}
                      onChange={(e) =>
                        updateItem(idx, { currency: e.target.value })
                      }
                    >
                      <option value="NGN">NGN</option>
                      <option value="USD">USD</option>
                      <option value="GBP">GBP</option>
                      <option value="EUR">EUR</option>
                    </select>
                  </td>
                  <td className="p-3">
                    <select
                      className="input w-32"
                      value={item.subscription_type}
                      onChange={(e) =>
                        updateItem(idx, {
                          subscription_type: e.target.value,
                          price: e.target.value === "free" ? "0" : item.price,
                          enable_one_time: isRecurringSubscription(e.target.value)
                            ? item.enable_one_time
                            : false,
                        })
                      }
                    >
                      <option value="monthly">Monthly</option>
                      <option value="weekly">Weekly</option>
                      <option value="yearly">Yearly</option>
                      <option value="one-time">One-Time</option>
                      <option value="free">Free</option>
                    </select>
                  </td>
                  <td className="p-3">
                    {isRecurring ? (
                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={item.enable_one_time}
                            onChange={(e) =>
                              updateItem(idx, {
                                enable_one_time: e.target.checked,
                              })
                            }
                            className="rounded border-[hsl(var(--border))]"
                          />
                          <span>Enable</span>
                        </label>
                        {item.enable_one_time && (
                          <input
                            type="number"
                            min="0"
                            className="input w-28"
                            placeholder="Full price"
                            value={item.one_time_price}
                            onChange={(e) =>
                              updateItem(idx, { one_time_price: e.target.value })
                            }
                          />
                        )}
                      </div>
                    ) : item.subscription_type === "free" ? (
                      <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        Free — Registration Only
                      </span>
                    ) : (
                      <span className="text-xs text-[hsl(var(--muted-foreground))]">
                        Already One-Time
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-right">
                    <button
                      onClick={() => savePrice(item)}
                      disabled={updatingKey === key}
                      className="btn-primary text-xs py-1.5 px-3.5"
                    >
                      {updatingKey === key ? "Saving…" : "Save"}
                    </button>
                  </td>
                </tr>
              );
            })}
            {items.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="p-6 text-center text-[hsl(var(--muted-foreground))]"
                >
                  No programs or skills found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
