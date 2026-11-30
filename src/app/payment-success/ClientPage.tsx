"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

const MAX_ATTEMPTS = 15; // ~60 seconds total polling window for Nigerian NIP bank transfers
const POLL_INTERVAL_MS = 4000;

export default function ClientPage({ refVal }: { refVal: string }) {
  const [status, setStatus] = useState<"pending" | "success" | "still_pending" | "error">("pending");
  const [attempt, setAttempt] = useState(1);
  const [message, setMessage] = useState("Verifying your payment with Flutterwave…");
  const [checking, setChecking] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelledRef = useRef(false);

  const checkOnce = useCallback(
    async (attemptNum: number) => {
      if (!refVal) {
        setStatus("error");
        setMessage("Missing payment reference.");
        return;
      }

      setChecking(true);
      setAttempt(attemptNum);
      try {
        const res = await fetch(
          `/api/payments/verify?ref=${encodeURIComponent(refVal)}`,
          { cache: "no-store" }
        );
        const json = await res.json().catch(() => ({}));
        if (cancelledRef.current) return;

        if (res.ok && json?.ok) {
          setStatus("success");
          setMessage(
            "Payment confirmed! Redirecting you to your dashboard in 4 seconds…"
          );
          timerRef.current = setTimeout(() => {
            window.location.href = "/dashboard/registrations";
          }, 4000);
          return;
        }

        // If payment is still settling (e.g. bank transfer), keep polling automatically
        if (json?.pending && attemptNum < MAX_ATTEMPTS) {
          setStatus("pending");
          setMessage(
            `Waiting for bank transfer confirmation (check ${attemptNum} of ${MAX_ATTEMPTS})… Bank transfers usually confirm within 15–60 seconds.`
          );
          timerRef.current = setTimeout(() => {
            if (!cancelledRef.current) {
              checkOnce(attemptNum + 1);
            }
          }, POLL_INTERVAL_MS);
          return;
        }

        if (json?.pending) {
          setStatus("still_pending");
          setMessage(
            "Your bank transfer is still processing with Flutterwave. You can tap 'Check Again Now' below, or visit My Registrations anytime to verify automatically."
          );
        } else {
          setStatus("error");
          setMessage(
            json?.error === "amount_or_currency_mismatch"
              ? "The paid amount did not match the program price. Please contact support."
              : json?.details ||
                  "We could not confirm this payment yet. If you paid by bank transfer, tap 'Check Again Now' or check My Registrations."
          );
        }
      } catch {
        if (cancelledRef.current) return;
        if (attemptNum < MAX_ATTEMPTS) {
          timerRef.current = setTimeout(() => {
            if (!cancelledRef.current) checkOnce(attemptNum + 1);
          }, POLL_INTERVAL_MS);
        } else {
          setStatus("still_pending");
          setMessage(
            "Network interruption while checking payment. Tap 'Check Again Now' to retry."
          );
        }
      } finally {
        if (!cancelledRef.current) setChecking(false);
      }
    },
    [refVal]
  );

  useEffect(() => {
    cancelledRef.current = false;
    checkOnce(1);

    // Also re-check immediately if the user returns from their bank app
    const onVisible = () => {
      if (document.visibilityState === "visible" && status !== "success") {
        if (timerRef.current) clearTimeout(timerRef.current);
        checkOnce(1);
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelledRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refVal]);

  const handleManualRetry = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setStatus("pending");
    setMessage("Re-checking your payment with Flutterwave…");
    checkOnce(1);
  };

  return (
    <div className="min-h-screen bg-[hsl(var(--background))] flex items-center justify-center px-6 py-20">
      <div className="bg-[hsl(var(--card))] border border-[hsl(var(--border))] p-8 sm:p-10 rounded-2xl shadow-xl max-w-lg w-full text-center">
        {status === "success" ? (
          <svg
            className="w-16 h-16 text-emerald-500 mx-auto mb-4"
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
        ) : status === "error" ? (
          <svg
            className="w-16 h-16 text-rose-500 mx-auto mb-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        ) : status === "still_pending" ? (
          <svg
            className="w-16 h-16 text-amber-500 mx-auto mb-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
        ) : (
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[hsl(var(--primary))] mx-auto mb-4" />
        )}

        <h1 className="text-2xl sm:text-3xl font-bold text-[hsl(var(--foreground))] font-heading mb-2">
          {status === "success"
            ? "Payment Successful"
            : status === "still_pending"
            ? "Awaiting Bank Confirmation"
            : status === "error"
            ? "Verification Issue"
            : "Confirming Payment…"}
        </h1>

        <p className="text-[hsl(var(--muted-foreground))] mb-5 text-sm sm:text-base">
          {message}
        </p>

        {status === "pending" && (
          <div className="w-full bg-[hsl(var(--muted))] rounded-full h-2 mb-5 overflow-hidden">
            <div
              className="bg-[hsl(var(--primary))] h-2 transition-all duration-500"
              style={{ width: `${Math.min(100, Math.round((attempt / MAX_ATTEMPTS) * 100))}%` }}
            />
          </div>
        )}

        <div className="flex flex-col gap-3 mt-4">
          {status !== "success" && (
            <button
              type="button"
              onClick={handleManualRetry}
              disabled={checking && status === "pending"}
              className="btn-primary w-full py-3 disabled:opacity-60"
            >
              {checking ? "Checking with Flutterwave…" : "Check Again Now"}
            </button>
          )}
          <Link
            href="/dashboard/registrations"
            className={`${
              status === "success" ? "btn-primary" : "btn-outline"
            } w-full inline-block py-3 text-center`}
          >
            Go to My Registrations
          </Link>
        </div>

        <p className="text-xs text-[hsl(var(--muted-foreground))] mt-6">
          Paid via bank transfer and still pending after 5 minutes? Send your receipt to{" "}
          <a
            href="mailto:mubeenacademy001@gmail.com"
            className="text-[hsl(var(--primary))] font-semibold hover:underline"
          >
            mubeenacademy001@gmail.com
          </a>
          .
        </p>
      </div>
    </div>
  );
}
