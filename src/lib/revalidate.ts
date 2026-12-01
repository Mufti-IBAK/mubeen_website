import { revalidatePath } from "next/cache";

/**
 * Immediately invalidates all public catalog, detail, admin, and SEO paths
 * whenever an admin creates, updates, or deletes programs, skills, pricing,
 * resources, or enrollments, or whenever a payment updates remaining slots.
 */
export function revalidateCatalogPaths(extraPaths?: string[]): void {
  const paths: Array<[string, ("page" | "layout")?]> = [
    ["/"],
    ["/programs"],
    ["/skill-up"],
    ["/resources"],
    ["/programs/[slug]", "page"],
    ["/programs/[slug]/register", "page"],
    ["/skill-up/[slug]", "page"],
    ["/skill-up/[slug]/register", "page"],
    ["/admin/programs"],
    ["/admin/skills"],
    ["/admin/pricing"],
    ["/admin/forms"],
    ["/admin/enrollments"],
    ["/dashboard/registrations"],
    ["/sitemap.xml"],
  ];

  for (const [p, type] of paths) {
    try {
      if (type) revalidatePath(p, type);
      else revalidatePath(p);
    } catch (err) {
      console.warn(`revalidatePath(${p}) warning:`, err);
    }
  }

  for (const extra of extraPaths || []) {
    if (!extra) continue;
    try {
      revalidatePath(extra);
    } catch {}
  }
}
