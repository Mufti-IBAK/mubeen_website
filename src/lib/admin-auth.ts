import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export interface AuthUser {
  id: string;
  email?: string;
}

export function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  const service =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!url || !anon || !service) {
    throw new Error("Missing Supabase environment variables");
  }
  return { url, anon, service };
}

/**
 * Cryptographically verifies the current user from either:
 * 1. Authorization: Bearer <jwt> header
 * 2. @supabase/ssr session cookies
 * 3. Legacy sb-access-token / sb:token cookie
 */
export async function getAuthenticatedUser(
  req: NextRequest
): Promise<AuthUser | null> {
  const { url, anon } = getSupabaseConfig();

  const authHeader =
    req.headers.get("authorization") || req.headers.get("Authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const jwt = authHeader.slice(7).trim();
    if (jwt) {
      const client = createClient(url, anon);
      const { data, error } = await client.auth.getUser(jwt);
      if (!error && data.user) {
        return { id: data.user.id, email: data.user.email };
      }
    }
  }

  try {
    const cookieStore = await cookies();

    // Try @supabase/ssr cookies first
    const ssrClient = createServerClient(url, anon, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: () => undefined as any,
      },
    });
    const { data, error } = await ssrClient.auth.getUser();
    if (!error && data.user) {
      return { id: data.user.id, email: data.user.email };
    }

    // Fallback to legacy sb-access-token / sb:token cookie if present
    const legacyToken =
      cookieStore.get("sb-access-token")?.value ||
      cookieStore.get("sb:token")?.value;
    if (legacyToken) {
      const client = createClient(url, anon);
      const { data: legacyData, error: legacyErr } =
        await client.auth.getUser(legacyToken);
      if (!legacyErr && legacyData.user) {
        return { id: legacyData.user.id, email: legacyData.user.email };
      }
    }
  } catch {
    // Ignore cookie read errors
  }

  return null;
}

/**
 * Verifies the requester is authenticated AND has role 'admin' or 'super_admin' in public.profiles.
 */
export async function requireAdmin(
  req: NextRequest
): Promise<{ user: AuthUser; role: "admin" | "super_admin" } | null> {
  const user = await getAuthenticatedUser(req);
  if (!user) return null;

  const { url, service } = getSupabaseConfig();
  const admin = createClient(url, service);
  const { data: profile, error } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (error || !profile) return null;
  if (profile.role === "admin" || profile.role === "super_admin") {
    return { user, role: profile.role };
  }
  return null;
}
