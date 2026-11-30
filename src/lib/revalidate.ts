import { revalidatePath } from "next/cache";

/**
 * Immediately invalidates all public catalog, detail, and SEO paths
 * whenever an admin updates programs, skills, pricing, or enrollments,
 * or whenever a payment activates/updates remaining slots.
 */
export function revalidateCatalogPaths(): void {
  try {
    revalidatePath("/");
    revalidatePath("/programs");
    revalidatePath("/skill-up");
    revalidatePath("/programs/[slug]", "page");
    revalidatePath("/skill-up/[slug]", "page");
    revalidatePath("/sitemap.xml");
  } catch (err) {
    console.warn("revalidateCatalogPaths warning:", err);
  }
}
