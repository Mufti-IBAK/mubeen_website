import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/admin-auth";
import { revalidateCatalogPaths } from "@/lib/revalidate";

function env(name: string, fallback?: string) {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v as string;
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const programId = Number(id);
    if (!programId || Number.isNaN(programId)) {
      return NextResponse.json(
        { ok: false, error: "Invalid id" },
        { status: 400 }
      );
    }

    const adminUser = await requireAdmin(req);
    if (!adminUser) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const serviceKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) {
      return NextResponse.json(
        { ok: false, error: "Service role not configured" },
        { status: 500 }
      );
    }

    const supabaseAdmin = createClient(
      env("NEXT_PUBLIC_SUPABASE_URL"),
      serviceKey
    );

    // Get slug for revalidation before delete
    const { data: row } = await supabaseAdmin
      .from("programs")
      .select("slug")
      .eq("id", programId)
      .maybeSingle();

    // Clean up polymorphic pricing_plans rows explicitly before deleting program
    await supabaseAdmin
      .from("pricing_plans")
      .delete()
      .eq("entity_type", "program")
      .eq("entity_id", programId);

    const { error } = await supabaseAdmin
      .from("programs")
      .delete()
      .eq("id", programId);

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 400 }
      );
    }

    revalidateCatalogPaths(
      row?.slug
        ? [`/programs/${row.slug}`, `/programs/${row.slug}/register`]
        : undefined
    );

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Server error" },
      { status: 500 }
    );
  }
}
