"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FiCheckCircle, FiX } from "react-icons/fi";

export const PENDING_PAYMENT_KEY = "mubeen_pending_payment";
const ACTIVE_TRANSFER_KEY = "mubeen_active_transfer";
const MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours

export type PendingPaymentRecord = {
  enrollmentId?: number | null;
  txRef?: string | null;
  amount?: string | number | null;
  currency?: string | null;
  startedAt: number;
};

export default function PendingPaymentWatcher() {
  const [confirmed, setConfirmed] = useState<{
    enrollmentId?: number;
    amount?: string | number | null;
    currency?: string | null;
  } | null>(null);
  const lastCheckRef = useRef<number>(0);

  const readPending = useCallback((): PendingPaymentRecord | null => {
    try {
      const raw = localStorage.getItem(PENDING_PAYMENT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PendingPaymentRecord;
        if (parsed?.startedAt && Date.now() - parsed.startedAt < MAX_AGE_MS) {
          if (parsed.enrollmentId || parsed.txRef) return parsed;
        } else {
          localStorage.removeItem(PENDING_PAYMENT_KEY);
        }
      }
      const rawTransfer = localStorage.getItem(ACTIVE_TRANSFER_KEY);
      if (rawTransfer) {
        const t = JSON.parse(rawTransfer);
        const notExpired =
          t?.transfer?.expires_at &&
          new Date(t.transfer.expires_at).getTime() > Date.now() - 30 * 60 * 1000;
        if (notExpired && (t?.enrollment_id || t?.tx_ref)) {
          return {
            enrollmentId: t.enrollment_id,
            txRef: t.tx_ref,
            amount: t.transfer?.amount,
            currency: t.transfer?.currency,
            startedAt: Date.now(),
          };
        }
      }
    } catch {}
    return null;
  }, []);

  const checkPending = useCallback(async () => {
    const pending = readPending();
    if (!pending) return;

    const now = Date.now();
    if (now - lastCheckRef.current < 8000) return;
    lastCheckRef.current = now;

    const params = new URLSearchParams();
    if (pending.txRef) params.set("ref", pending.txRef);
    if (pending.enrollmentId) params.set("id", String(pending.enrollmentId));
    if (!params.toString()) return;

    try {
      const res = await fetch(`/api/payments/verify?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok) {
        try {
          localStorage.removeItem(PENDING_PAYMENT_KEY);
          localStorage.removeItem(ACTIVE_TRANSFER_KEY);
        } catch {}
        setConfirmed({
          enrollmentId: json.id || pending.enrollmentId || undefined,
          amount: pending.amount,
          currency: pending.currency,
        });
      }
    } catch {}
  }, [readPending]);

  useEffect(() => {
    checkPending();

    const onReturn = () => {
      if (document.visibilityState === "visible") {
        checkPending();
      }
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", checkPending);
    const interval = setInterval(checkPending, 15000);

    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", checkPending);
      clearInterval(interval);
    };
  }, [checkPending]);

  if (!confirmed) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-confirmed-title"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-emerald-500/30 bg-[hsl(var(--card))] p-6 sm:p-8 shadow-2xl text-center space-y-4">
        <button
          type="button"
          onClick={() => setConfirmed(null)}
          aria-label="Close confirmation"
          className="absolute right-4 top-4 p-1.5 rounded-lg text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--muted))]"
        >
          <FiX className="w-5 h-5" />
        </button>

        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
          <FiCheckCircle className="w-10 h-10" />
        </div>

        <h2
          id="payment-confirmed-title"
          className="text-2xl font-extrabold text-[hsl(var(--foreground))]"
        >
          Payment Successful!
        </h2>

        <p className="text-sm text-[hsl(var(--muted-foreground))]">
          Your payment
          {confirmed.amount
            ? ` of ${confirmed.currency || "NGN"} ${Number(
                confirmed.amount
              ).toLocaleString()}`
            : ""}{" "}
          has been verified automatically. Your enrollment is now{" "}
          <strong className="text-emerald-600 dark:text-emerald-400">Active</strong>,
          and a confirmation receipt has been sent to your email.
        </p>

        <div className="flex flex-col gap-2.5 pt-2">
          <Link
            href="/dashboard/registrations"
            onClick={() => setConfirmed(null)}
            className="btn-primary w-full py-3 text-center font-semibold"
          >
            Go to My Registrations &amp; Classroom
          </Link>
          <button
            type="button"
            onClick={() => setConfirmed(null)}
            className="btn-outline w-full py-2.5 text-sm"
          >
            Stay on This Page
          </button>
        </div>
      </div>
    </div>
  );
}
