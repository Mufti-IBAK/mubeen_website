import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function RegisterRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ program?: string; skill?: string }>;
}) {
  const sp = await searchParams;
  if (sp?.program) {
    redirect(`/programs/${encodeURIComponent(sp.program)}/register`);
  }
  if (sp?.skill) {
    redirect(`/skill-up/${encodeURIComponent(sp.skill)}/register`);
  }
  redirect("/programs");
}
