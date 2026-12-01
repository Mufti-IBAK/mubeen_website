import { NextRequest, NextResponse } from "next/server";
import { signSummaryToken } from "@/lib/payment-utils";

// Create a signed token for summary data and redirect to /payment/summary?token=...
export async function POST(req: NextRequest) {
  try {
    const ct = req.headers.get("content-type") || "";
    let body: any = {};
    if (ct.includes("application/json")) body = await req.json();
    else {
      const fd = await req.formData();
      fd.forEach((v, k) => (body[k] = String(v)));
    }

    const payload = {
      full_name: String(body.full_name || ""),
      email: String(body.email || ""),
      kind: String(body.kind || "program"),
      amount: String(body.amount || ""),
      currency: String(body.currency || "NGN"),
      program_id: body.program_id ? Number(body.program_id) : undefined,
      skill_id: body.skill_id ? Number(body.skill_id) : undefined,
      plan_id: body.plan_id ? Number(body.plan_id) : undefined,
      subscription_type: body.subscription_type
        ? String(body.subscription_type)
        : undefined,
      description: body.description ? String(body.description) : undefined,
      enrollment_id:
        body.enrollment_id || body.se
          ? String(body.enrollment_id || body.se)
          : undefined,
    };

    const token = signSummaryToken(payload);
    const origin = req.nextUrl.origin;
    const url = new URL("/payment/summary", origin);
    url.searchParams.set("token", token);
    return NextResponse.redirect(url.toString(), 302);
  } catch (e: any) {
    console.error("Summary token creation error:", e?.message || e);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
