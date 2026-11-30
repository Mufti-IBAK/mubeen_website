import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/admin-auth";
import { verifyEnrollmentWithFlutterwave } from "@/lib/payment-utils";

function getEnv(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

export async function POST(req: NextRequest) {
  try {
    const adminUser = await requireAdmin(req);
    if (!adminUser) {
      return NextResponse.json({ error: "unauthorized" }, { status: 403 });
    }

    const FLW_SK = getEnv("FLUTTERWAVE_SECRET_KEY");
    const SUPABASE_URL = getEnv("NEXT_PUBLIC_SUPABASE_URL");
    const SUPABASE_SERVICE =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE!);

    // Fetch all active/pending unpaid enrollments (not cancelled), ordered newest first
    const { data: enrollments, error: fetchErr } = await admin
      .from("enrollments")
      .select("id, user_name, user_email, program_title, tx_ref, status, payment_status")
      .eq("payment_status", "unpaid")
      .neq("status", "cancelled")
      .order("created_at", { ascending: false })
      .limit(100);

    if (fetchErr) {
      return NextResponse.json(
        { ok: false, error: fetchErr.message },
        { status: 500 }
      );
    }

    let verified = 0;
    let alreadyPaid = 0;
    let failed = 0;
    const errors: any[] = [];
    const verifiedEnrollments: any[] = [];

    for (const enrollment of enrollments || []) {
      try {
        const res = await verifyEnrollmentWithFlutterwave(
          admin,
          FLW_SK,
          enrollment.id
        );

        if (res.ok && res.alreadyPaid) {
          alreadyPaid++;
          continue;
        }

        if (res.ok && res.verified) {
          verified++;
          verifiedEnrollments.push({
            id: enrollment.id,
            user_name: enrollment.user_name,
            user_email: enrollment.user_email,
            program_title: enrollment.program_title || "Program Enrollment",
            amount: Number(res.data?.amount || 0),
            currency: res.data?.currency || "NGN",
            tx_ref: res.data?.tx_ref || enrollment.tx_ref,
            flw_ref: res.data?.flw_ref || "",
            bank: res.richMeta?.bank_name || "N/A",
            originator: res.richMeta?.originator_name || "N/A",
          });
        } else {
          failed++;
          errors.push({
            id: enrollment.id,
            error: res.error || "Not paid on Flutterwave",
          });
        }
      } catch (e: any) {
        failed++;
        errors.push({ id: enrollment.id, error: e.message });
      }
    }

    // Fetch webhook health summary so admins can verify Flutterwave webhooks are arriving
    const { data: webhookEvents } = await admin
      .from("payment_events")
      .select("status, created_at")
      .eq("event_type", "webhook_received")
      .order("created_at", { ascending: false })
      .limit(20);

    return NextResponse.json({
      ok: true,
      summary: {
        total_processed: enrollments?.length || 0,
        verified,
        already_paid: alreadyPaid,
        failed,
        errors: errors.slice(0, 20),
        verified_enrollments: verifiedEnrollments,
        webhook_health: {
          recent_count: webhookEvents?.length || 0,
          last_received_at: webhookEvents?.[0]?.created_at || null,
          last_status: webhookEvents?.[0]?.status || null,
        },
      },
    });
  } catch (e: any) {
    console.error("Bulk verify error:", e);
    return NextResponse.json(
      { ok: false, error: e.message || "server_error" },
      { status: 500 }
    );
  }
}
