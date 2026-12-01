"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiCopy,
  FiCreditCard,
  FiRefreshCw,
  FiShield,
} from "react-icons/fi";
import { supabase } from "@/lib/supabaseClient";

const STORAGE_KEY = "mubeen_active_transfer";

type TransferDetails = {
  account_number: string;
  bank_name: string;
  amount: number;
  currency: string;
  reference?: string;
  note?: string;
  expires_at: string;
};

type StoredTransfer = {
  enrollment_id: number;
  tx_ref: string;
  transfer: TransferDetails;
};

interface Props {
  full_name: string;
  email: string;
  kind: "program" | "skill" | "donation" | "other";
  program_id?: number;
  skill_id?: number;
  plan_id?: number;
  subscription_type?: string;
  is_renewal?: boolean;
  description?: string;
  amount: string;
  currency: string;
  enrollment_id?: string;
}

function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(
    0,
    Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000)
  );
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function PaymentCheckoutActions({
  full_name,
  email,
  kind,
  program_id,
  skill_id,
  plan_id,
  subscription_type,
  is_renewal,
  description,
  amount,
  currency,
  enrollment_id,
}: Props) {
  const [activeTransfer, setActiveTransfer] = useState<StoredTransfer | null>(
    null
  );
  const [generating, setGenerating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [paid, setPaid] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copiedField, setCopiedField] = useState<"account" | "amount" | null>(
    null
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isNgn = (currency || "NGN").toUpperCase() === "NGN";

  const clearStored = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem("mubeen_pending_payment");
    } catch {}
  }, []);

  const saveStored = useCallback((data: StoredTransfer) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      localStorage.setItem(
        "mubeen_pending_payment",
        JSON.stringify({
          enrollmentId: data.enrollment_id,
          txRef: data.tx_ref,
          amount: data.transfer.amount,
          currency: data.transfer.currency,
          startedAt: Date.now(),
        })
      );
    } catch {}
  }, []);

  // Verify active transfer against backend
  const checkTransferStatus = useCallback(
    async (txRef: string, enrollmentIdNum: number, manual = false) => {
      if (manual) {
        setChecking(true);
        setStatusMsg("Checking with Flutterwave for your bank transfer…");
      }
      try {
        const res = await fetch(
          `/api/payments/verify?ref=${encodeURIComponent(txRef)}&id=${enrollmentIdNum}`,
          { cache: "no-store" }
        );
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.ok) {
          setPaid(true);
          clearStored();
          setStatusMsg(
            "Payment confirmed! Redirecting to your registrations…"
          );
          if (pollRef.current) clearInterval(pollRef.current);
          setTimeout(() => {
            window.location.href = "/dashboard/registrations";
          }, 2500);
          return true;
        }
        if (manual) {
          setStatusMsg(
            "Transfer not confirmed yet. Bank transfers typically take 15–60 seconds—we will keep checking automatically."
          );
        }
      } catch {
        if (manual) {
          setStatusMsg("Network error while checking. Please try again.");
        }
      } finally {
        if (manual) setChecking(false);
      }
      return false;
    },
    [clearStored]
  );

  // Restore active virtual account on mount (survives Chrome reload!)
  useEffect(() => {
    let mounted = true;
    const restore = async () => {
      // 1. Check localStorage first for instant zero-flicker restore
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as StoredTransfer;
          const notExpired =
            parsed?.transfer?.expires_at &&
            new Date(parsed.transfer.expires_at).getTime() > Date.now() + 30000;
          const matchesEnrollment =
            !enrollment_id ||
            String(parsed.enrollment_id) === String(enrollment_id);
          if (parsed?.tx_ref && parsed?.transfer?.account_number && notExpired && matchesEnrollment) {
            if (mounted) setActiveTransfer(parsed);
            await checkTransferStatus(parsed.tx_ref, parsed.enrollment_id, false);
            return;
          }
        }
      } catch {}

      // 2. Also check server DB if we have an enrollment_id (works even if cache/storage was cleared)
      if (enrollment_id) {
        try {
          const { data: session } = await supabase.auth.getSession();
          const token = session.session?.access_token;
          const res = await fetch(
            `/api/payments/bank-transfer?enrollment_id=${encodeURIComponent(
              enrollment_id
            )}${is_renewal ? "&is_renewal=true" : ""}`,
            {
              headers: token ? { Authorization: `Bearer ${token}` } : undefined,
              cache: "no-store",
            }
          );
          const json = await res.json().catch(() => ({}));
          if (!mounted) return;
          if (json?.already_paid) {
            setPaid(true);
            clearStored();
            setTimeout(() => {
              window.location.href = "/dashboard/registrations";
            }, 2000);
            return;
          }
          if (json?.active && json?.transfer?.account_number) {
            const restored: StoredTransfer = {
              enrollment_id: Number(json.enrollment_id),
              tx_ref: json.tx_ref,
              transfer: json.transfer,
            };
            setActiveTransfer(restored);
            saveStored(restored);
            await checkTransferStatus(restored.tx_ref, restored.enrollment_id, false);
          }
        } catch {}
      }
    };
    restore();
    return () => {
      mounted = false;
    };
  }, [enrollment_id, checkTransferStatus, clearStored, saveStored]);

  // Live countdown tick + 5-second background polling + immediate check on return from bank app
  useEffect(() => {
    if (!activeTransfer || paid) return;

    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    pollRef.current = setInterval(() => {
      checkTransferStatus(
        activeTransfer.tx_ref,
        activeTransfer.enrollment_id,
        false
      );
    }, 5000);

    const onReturn = () => {
      if (document.visibilityState === "visible") {
        checkTransferStatus(
          activeTransfer.tx_ref,
          activeTransfer.enrollment_id,
          false
        );
      }
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);

    return () => {
      clearInterval(tick);
      if (pollRef.current) clearInterval(pollRef.current);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [activeTransfer, paid, checkTransferStatus]);

  const handleGenerateBankTransfer = async () => {
    setGenerating(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;

      const res = await fetch("/api/payments/bank-transfer", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          full_name,
          email,
          kind,
          program_id,
          skill_id,
          plan_id,
          subscription_type,
          is_renewal: Boolean(is_renewal),
          description,
          amount,
          currency,
          enrollment_id: enrollment_id ? Number(enrollment_id) : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (json?.already_paid) {
        setPaid(true);
        clearStored();
        setTimeout(() => {
          window.location.href = "/dashboard/registrations";
        }, 2000);
        return;
      }

      if (!res.ok || !json?.ok || !json?.transfer?.account_number) {
        setErrorMsg(
          json?.message ||
            "Could not generate bank transfer account right now. Please use Card / Flutterwave Checkout below."
        );
        return;
      }

      const data: StoredTransfer = {
        enrollment_id: Number(json.enrollment_id),
        tx_ref: json.tx_ref,
        transfer: json.transfer,
      };
      setActiveTransfer(data);
      saveStored(data);
    } catch {
      setErrorMsg(
        "Network error. Please check your connection or use Flutterwave Checkout below."
      );
    } finally {
      setGenerating(false);
    }
  };

  const copyText = async (value: string, field: "account" | "amount") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {}
  };

  if (paid) {
    return (
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center space-y-3">
        <FiCheckCircle className="w-12 h-12 text-emerald-500 mx-auto" />
        <h3 className="text-xl font-bold text-emerald-700 dark:text-emerald-300">
          Payment Confirmed!
        </h3>
        <p className="text-sm text-[hsl(var(--muted-foreground))]">
          {statusMsg || "Your enrollment is now active. Redirecting to your dashboard…"}
        </p>
        <Link
          href="/dashboard/registrations"
          className="btn-primary inline-block mt-2"
        >
          Go to My Registrations
        </Link>
      </div>
    );
  }

  const isExpired =
    activeTransfer &&
    new Date(activeTransfer.transfer.expires_at).getTime() <= nowMs;

  return (
    <div className="space-y-4">
      {/* Option 1: In-Page Bank Transfer (Cowrywise-style, 100% Chrome reload-proof) */}
      {isNgn && activeTransfer && !isExpired ? (
        <div className="rounded-2xl border-2 border-[hsl(var(--primary))]/40 bg-[hsl(var(--card))] p-5 sm:p-6 shadow-md space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <h3 className="font-bold text-lg text-[hsl(var(--foreground))]">
                Transfer to This Account
              </h3>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
              <FiClock className="w-3.5 h-3.5" />
              Expires in {formatCountdown(activeTransfer.transfer.expires_at, nowMs)}
            </span>
          </div>

          <p className="text-xs sm:text-sm text-[hsl(var(--muted-foreground))] bg-[hsl(var(--muted))] px-3.5 py-2.5 rounded-lg flex items-start gap-2">
            <FiShield className="w-4 h-4 text-[hsl(var(--primary))] shrink-0 mt-0.5" />
            <span>
              <strong>Safe to switch to your bank app:</strong> Even if Chrome reloads when you return, this account number stays saved and your payment verifies automatically.
            </span>
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--background))] p-3.5">
              <div className="text-xs uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
                Bank Name
              </div>
              <div className="font-bold text-base mt-1 text-[hsl(var(--foreground))]">
                {activeTransfer.transfer.bank_name}
              </div>
            </div>

            <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--background))] p-3.5 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
                  Exact Amount
                </div>
                <div className="font-bold text-base mt-1 text-[hsl(var(--foreground))]">
                  {activeTransfer.transfer.currency}{" "}
                  {Number(activeTransfer.transfer.amount).toLocaleString()}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  copyText(String(activeTransfer.transfer.amount), "amount")
                }
                className="btn-outline !px-2.5 !py-1.5 text-xs flex items-center gap-1 shrink-0"
              >
                {copiedField === "amount" ? (
                  <>
                    <FiCheck className="w-3.5 h-3.5 text-emerald-500" /> Copied
                  </>
                ) : (
                  <>
                    <FiCopy className="w-3.5 h-3.5" /> Copy
                  </>
                )}
              </button>
            </div>

            <div className="sm:col-span-2 rounded-xl border-2 border-[hsl(var(--primary))]/30 bg-[hsl(var(--primary))]/5 p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
                  Account Number (One-Time Virtual Account)
                </div>
                <div className="font-mono font-extrabold text-2xl sm:text-3xl tracking-wider mt-1 text-[hsl(var(--foreground))]">
                  {activeTransfer.transfer.account_number}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  copyText(activeTransfer.transfer.account_number, "account")
                }
                className="btn-primary !px-4 !py-2.5 text-sm flex items-center gap-1.5 shrink-0"
              >
                {copiedField === "account" ? (
                  <>
                    <FiCheck className="w-4 h-4" /> Copied!
                  </>
                ) : (
                  <>
                    <FiCopy className="w-4 h-4" /> Copy
                  </>
                )}
              </button>
            </div>
          </div>

          {statusMsg && (
            <p className="text-xs sm:text-sm text-[hsl(var(--primary))] font-medium">
              {statusMsg}
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={() =>
                checkTransferStatus(
                  activeTransfer.tx_ref,
                  activeTransfer.enrollment_id,
                  true
                )
              }
              disabled={checking}
              className="btn-primary flex-1 py-3 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <FiRefreshCw className={`w-4 h-4 ${checking ? "animate-spin" : ""}`} />
              {checking ? "Checking Transfer…" : "I Have Sent the Money — Verify Now"}
            </button>
          </div>

          <p className="text-[11px] text-center text-[hsl(var(--muted-foreground))]">
            Listening automatically every 5 seconds… Reference:{" "}
            <span className="font-mono">{activeTransfer.tx_ref}</span>
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {isNgn && (
            <button
              type="button"
              onClick={handleGenerateBankTransfer}
              disabled={generating}
              className="btn-primary w-full py-3.5 text-base font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {generating ? (
                <>
                  <FiRefreshCw className="w-4 h-4 animate-spin" />
                  Generating Your Bank Account…
                </>
              ) : isExpired ? (
                "Generate New Bank Transfer Account"
              ) : (
                "Pay via Bank Transfer (Recommended — Stays on Page)"
              )}
            </button>
          )}
          {errorMsg && (
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-sm">
              {errorMsg}
            </div>
          )}
        </div>
      )}

      {/* Option 2: Standard Flutterwave Hosted Checkout (Card / USSD / International) */}
      <form
        action="/api/payments/initiate"
        method="post"
        onSubmit={() => {
          try {
            if (enrollment_id) {
              localStorage.setItem(
                "mubeen_pending_payment",
                JSON.stringify({
                  enrollmentId: Number(enrollment_id),
                  amount,
                  currency,
                  startedAt: Date.now(),
                })
              );
            }
          } catch {}
        }}
      >
        <input type="hidden" name="full_name" value={full_name} />
        <input type="hidden" name="email" value={email} />
        <input type="hidden" name="kind" value={kind} />
        {program_id ? (
          <input type="hidden" name="program_id" value={String(program_id)} />
        ) : null}
        {skill_id ? (
          <input type="hidden" name="skill_id" value={String(skill_id)} />
        ) : null}
        {plan_id ? (
          <input type="hidden" name="plan_id" value={String(plan_id)} />
        ) : null}
        {subscription_type ? (
          <input
            type="hidden"
            name="subscription_type"
            value={subscription_type}
          />
        ) : null}
        {is_renewal ? (
          <input type="hidden" name="is_renewal" value="true" />
        ) : null}
        {description ? (
          <input type="hidden" name="description" value={description} />
        ) : null}
        <input type="hidden" name="amount" value={amount} />
        <input type="hidden" name="currency" value={currency} />
        {enrollment_id ? (
          <input type="hidden" name="enrollment_id" value={enrollment_id} />
        ) : null}
        <button
          type="submit"
          className={`${
            isNgn ? "btn-outline" : "btn-primary"
          } w-full py-3 flex items-center justify-center gap-2 text-sm`}
        >
          <FiCreditCard className="w-4 h-4" />
          {isNgn
            ? "Or Pay with Card / USSD (Flutterwave Checkout)"
            : "Proceed to Flutterwave Checkout"}
        </button>
      </form>
    </div>
  );
}
