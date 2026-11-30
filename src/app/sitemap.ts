import type { MetadataRoute } from "next";
import { supabase } from "@/lib/supabaseClient";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://mubeenacademy.com";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, lastModified: now, changeFrequency: "weekly", priority: 1.0 },
    { url: `${siteUrl}/programs`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteUrl}/skill-up`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteUrl}/about`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/resources`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/quick-guide`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
  ];

  try {
    const [{ data: programs }, { data: skills }] = await Promise.all([
      supabase.from("programs").select("slug, created_at"),
      supabase.from("skills").select("slug, created_at"),
    ]);

    const programEntries: MetadataRoute.Sitemap = ((programs as Array<{ slug: string; created_at?: string }>) || [])
      .filter((p) => p?.slug)
      .map((p) => ({
        url: `${siteUrl}/programs/${p.slug}`,
        lastModified: p.created_at ? new Date(p.created_at) : now,
        changeFrequency: "weekly",
        priority: 0.8,
      }));

    const skillEntries: MetadataRoute.Sitemap = ((skills as Array<{ slug: string; created_at?: string }>) || [])
      .filter((s) => s?.slug)
      .map((s) => ({
        url: `${siteUrl}/skill-up/${s.slug}`,
        lastModified: s.created_at ? new Date(s.created_at) : now,
        changeFrequency: "weekly",
        priority: 0.8,
      }));

    return [...staticRoutes, ...programEntries, ...skillEntries];
  } catch {
    return staticRoutes;
  }
}
