import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function PaymentGuideRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ enrollment_id?: string; se?: string }>;
}) {
  const sp = await searchParams;
  const enrollmentId = sp?.enrollment_id || sp?.se;
  if (enrollmentId) {
    redirect(`/payment?enrollment_id=${encodeURIComponent(enrollmentId)}`);
  }
  redirect("/payment");
}
