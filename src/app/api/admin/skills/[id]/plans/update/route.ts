import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { revalidateCatalogPaths } from "@/lib/revalidate";

function getBearer(req: NextRequest) {
  const h =
    req.headers.get("authorization") || req.headers.get("Authorization");
  if (!h) return null;
  const p = h.split(" ");
  return p.length === 2 && /^bearer$/i.test(p[0]) ? p[1] : null;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const skillId = Number(id);
    if (!skillId || isNaN(skillId)) {
      return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));

    // Auth check
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    const bearer = getBearer(req);
    const cookieStore = await cookies();
    const s = createServerClient(url, anon, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: () => undefined as any,
      },
    });

    let user: any = null;
    if (bearer) {
      const tmp = createClient(url, anon);
      const u = await tmp.auth.getUser(bearer);
      user = u.data.user;
    } else {
      const u = await s.auth.getUser();
      user = u.data.user;
    }

    if (!user)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const admin = createClient(url, service);
    // Verify admin
    const { data: prof } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (prof?.role !== "admin" && prof?.role !== "super_admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Upsert unified pricing_plans entry for this skill
    const subscriptionType = String(body?.subscription_type || "monthly");
    const { data: existing } = await admin
      .from("pricing_plans")
      .select("id")
      .eq("entity_type", "skill")
      .eq("entity_id", skillId)
      .maybeSingle();

    if (existing) {
      const { error } = await admin
        .from("pricing_plans")
        .update({
          price: body.price,
          currency: body.currency || "NGN",
          subscription_type: subscriptionType,
        })
        .eq("id", existing.id);
      if (error) throw error;
    } else {
      const { error } = await admin.from("pricing_plans").insert({
        entity_type: "skill",
        entity_id: skillId,
        price: body.price,
        currency: body.currency || "NGN",
        subscription_type: subscriptionType,
      });
      if (error) throw error;
    }

    revalidateCatalogPaths();
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error(e);
    return NextResponse.json(
      { error: e.message || "Server Error" },
      { status: 500 }
    );
  }
}
