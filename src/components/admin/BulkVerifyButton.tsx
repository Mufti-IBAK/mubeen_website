"use client";

import { useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

export default function BulkVerifyButton() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runBulkVerify = async () => {
    if (
      !confirm(
        "This will check all pending/unpaid enrollments (including all historical payment attempts) against Flutterwave. Continue?"
      )
    ) {
      return;
    }

    setLoading(true);
    setResult(null);
    setErrorMsg(null);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setErrorMsg("Not authenticated. Please log in as an admin.");
        setLoading(false);
        return;
      }

      const res = await fetch("/api/admin/payments/bulk-verify", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const json = await res.json();

      if (json.ok) {
        setResult(json.summary);
      } else {
        setErrorMsg(json.error || "Bulk verification failed");
      }
    } catch (e: any) {
      setErrorMsg(e.message || "Connection failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="p-6 bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-xl shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-xl font-bold text-[hsl(var(--foreground))]">
              Bulk Payment Verification
            </h2>
            <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
              Checks every unpaid enrollment (across all recorded checkout attempts and scoped email matches) directly against Flutterwave, activates paid records, and auto-cancels duplicate pending rows.
            </p>
          </div>
          <Link href="/admin/enrollments" className="btn-outline shrink-0">
            View Enrollment Registry
          </Link>
        </div>

        <button
          onClick={runBulkVerify}
          disabled={loading}
          className="btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? "Verifying with Flutterwave…" : "Run Bulk Verification"}
        </button>

        {errorMsg && (
          <div className="mt-4 p-4 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-sm">
            {errorMsg}
          </div>
        )}

        {result && (
          <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-[hsl(var(--muted))] rounded-lg border border-[hsl(var(--border))]">
              <h3 className="font-bold mb-2 text-sm uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
                Verification Summary
              </h3>
              <ul className="space-y-1 text-sm">
                <li>
                  Total Checked:{" "}
                  <span className="font-semibold">{result.total_processed}</span>
                </li>
                <li className="text-emerald-600 dark:text-emerald-400">
                  Newly Verified:{" "}
                  <span className="font-semibold">{result.verified}</span>
                </li>
                <li className="text-amber-600 dark:text-amber-400">
                  Still Unpaid / Failed:{" "}
                  <span className="font-semibold">{result.failed}</span>
                </li>
              </ul>
            </div>

            {result.webhook_health && (
              <div className="p-4 bg-[hsl(var(--muted))] rounded-lg border border-[hsl(var(--border))]">
                <h3 className="font-bold mb-2 text-sm uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
                  Flutterwave Webhook Health
                </h3>
                {result.webhook_health.recent_count > 0 ? (
                  <p className="text-sm text-emerald-600 dark:text-emerald-400">
                    Active — {result.webhook_health.recent_count} recent webhook(s). Last received:{" "}
                    <span className="font-mono text-xs">
                      {new Date(result.webhook_health.last_received_at).toLocaleString()}
                    </span>{" "}
                    ({result.webhook_health.last_status})
                  </p>
                ) : (
                  <p className="text-sm text-amber-600 dark:text-amber-400">
                    No webhooks received yet. Ensure Flutterwave Dashboard → Settings → Webhooks URL is set to{" "}
                    <code className="text-xs px-1 py-0.5 rounded bg-[hsl(var(--background))]">
                      https://mubeen-website.vercel.app/api/webhooks/flutterwave
                    </code>{" "}
                    and its Secret Hash matches your Vercel{" "}
                    <code className="text-xs">FLUTTERWAVE_SECRET_HASH</code>.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Verified Enrollments Table */}
      {result &&
        result.verified_enrollments &&
        result.verified_enrollments.length > 0 && (
          <div className="bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-xl shadow-sm overflow-hidden">
            <div className="px-6 py-4 bg-emerald-500/10 border-b border-[hsl(var(--border))]">
              <h3 className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                Verified Enrollments ({result.verified_enrollments.length})
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[hsl(var(--border))]">
                <thead className="bg-[hsl(var(--muted))]">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-[hsl(var(--muted-foreground))] uppercase">
                      ID
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-[hsl(var(--muted-foreground))] uppercase">
                      Student
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-[hsl(var(--muted-foreground))] uppercase">
                      Program
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-[hsl(var(--muted-foreground))] uppercase">
                      Amount
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-[hsl(var(--muted-foreground))] uppercase">
                      Bank
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-[hsl(var(--muted-foreground))] uppercase">
                      Transaction
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[hsl(var(--border))]">
                  {result.verified_enrollments.map((enrollment: any) => (
                    <tr
                      key={enrollment.id}
                      className="hover:bg-[hsl(var(--muted))]/50"
                    >
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                        #{enrollment.id}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm font-medium">
                          {enrollment.user_name}
                        </div>
                        <div className="text-xs text-[hsl(var(--muted-foreground))]">
                          {enrollment.user_email}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm">
                        {enrollment.program_title}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold">
                        {enrollment.currency}{" "}
                        {Number(enrollment.amount || 0).toLocaleString()}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm">{enrollment.bank}</div>
                        <div className="text-xs text-[hsl(var(--muted-foreground))]">
                          {enrollment.originator}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-xs font-mono">
                          {enrollment.tx_ref}
                        </div>
                        <div className="text-xs font-mono text-[hsl(var(--muted-foreground))]">
                          {enrollment.flw_ref}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      {/* Unpaid / Error Rows */}
      {result && result.errors && result.errors.length > 0 && (
        <div className="bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-amber-500/10 border-b border-[hsl(var(--border))]">
            <h3 className="text-lg font-bold text-amber-700 dark:text-amber-400">
              Still Unpaid / Not Found on Flutterwave ({result.errors.length})
            </h3>
          </div>

          <div className="p-4">
            <ul className="space-y-2">
              {result.errors.map((err: any, i: number) => (
                <li
                  key={i}
                  className="p-3 bg-[hsl(var(--muted))] rounded-lg text-sm"
                >
                  <span className="font-semibold">Enrollment #{err.id}:</span>{" "}
                  {err.error}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
