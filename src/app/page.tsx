import React from "react";
import { supabase } from "@/lib/supabaseClient";
import { TestimonialSlider, Testimonial, Quote } from "@/components/TestimonialSlider";
import { HeroIslamic } from "@/components/home/HeroIslamic";
import { CoreValuesSection } from "@/components/CoreValuesSection";
import { StatsBand } from "@/components/home/StatsBand";
import { HighlightCards } from "@/components/home/HighlightCards";
import { CTASection } from "@/components/home/CTASection";
import { FaqAccordion } from "@/components/FaqAccordion";
import { CoursesSlider } from "@/components/home/CoursesSlider";
import { SkillsSlider } from "@/components/home/SkillsSlider";
import { Program } from "@/components/ProgramCard";

export const revalidate = 300;

export default async function HomePage() {
  // Fetch testimonials, quotes, programs, skills, and unified pricing plans concurrently
  const [testimonialsResult, quotesResult, programsResult, skillsResult, pricingResult] = await Promise.all([
    supabase.from('testimonials').select('*'),
    supabase.from('quotes').select('*'),
    supabase.from('programs').select('*').order('is_flagship', { ascending: false }),
    supabase.from('skills').select('*').order('is_flagship', { ascending: false }),
    supabase.from('pricing_plans').select('entity_type, entity_id, price, currency'),
  ]);

  if ((testimonialsResult as any)?.error) {
    console.error('Failed to fetch testimonials:', (testimonialsResult as any).error);
  }
  if ((quotesResult as any)?.error) {
    console.error('Failed to fetch quotes:', (quotesResult as any).error);
  }

  const testimonials: Testimonial[] = ((testimonialsResult as any)?.data ?? []) as Testimonial[];
  const quotes: Quote[] = ((quotesResult as any)?.data ?? []) as Quote[];

  // Build lowest starting price maps from unified pricing_plans
  const allPlans = ((pricingResult as any)?.data ?? []) as Array<{
    entity_type: string;
    entity_id: number;
    price: number;
    currency: string;
  }>;

  const plansMap: Record<number, number> = {};
  const currencyMap: Record<number, string> = {};
  const skillPlansMap: Record<number, number> = {};
  const skillCurrencyMap: Record<number, string> = {};

  for (const p of allPlans) {
    const price = Number(p.price || 0);
    if (price <= 0) continue;
    if (p.entity_type === 'program') {
      if (!plansMap[p.entity_id] || price < plansMap[p.entity_id]) {
        plansMap[p.entity_id] = price;
        currencyMap[p.entity_id] = p.currency || 'NGN';
      }
    } else if (p.entity_type === 'skill') {
      if (!skillPlansMap[p.entity_id] || price < skillPlansMap[p.entity_id]) {
        skillPlansMap[p.entity_id] = price;
        skillCurrencyMap[p.entity_id] = p.currency || 'NGN';
      }
    }
  }

  const rawPrograms = ((programsResult as any)?.data ?? []) as Program[];
  const programs = rawPrograms.map(p => ({
    ...p,
    price_start: plansMap[p.id] ? `${currencyMap[p.id]} ${plansMap[p.id].toLocaleString()}` : undefined
  }));

  const rawSkills = ((skillsResult as any)?.data ?? []) as Program[];
  const skills = rawSkills.map(p => ({
    ...p,
    price_start: skillPlansMap[p.id] ? `${skillCurrencyMap[p.id]} ${skillPlansMap[p.id].toLocaleString()}` : undefined
  }));

  const faqData = [
    {
      question: "Who is the 24-Month Program for?",
      answer: "This program is designed for sincere seekers of authentic Islamic knowledge, regardless of age or background. It is ideal for those who want a structured, comprehensive curriculum covering the core sciences of the Deen."
    },
    {
      question: "What are the technical requirements to join?",
      answer: "You will need a stable internet connection, a device (computer, tablet, or smartphone) with a modern web browser, and the ability to join live sessions via standard video conferencing software. All materials are accessible through our student portal."
    },
    {
      question: "What if I miss a live class?",
      answer: "We understand that schedules can be demanding. All live sessions are recorded and made available to students within 24 hours, so you can catch up at your own convenience."
    },
    {
      question: "How are payments handled?",
      answer: "Payments are processed securely through our trusted payment partner, Flutterwave. We accept various methods including card, bank transfer, and USSD for your convenience. Enrollment is confirmed upon successful payment."
    }
  ];

  return (
    <>
      <HeroIslamic />
      <StatsBand />
      <CoreValuesSection />
      <HighlightCards />
      <CoursesSlider programs={programs} />
      {skills.length > 0 && <SkillsSlider programs={skills} />}
      <TestimonialSlider testimonials={testimonials} quotes={quotes} />

      {/* Homepage FAQ */}
      <section className="py-16 bg-brand-bg" role="region" aria-label="Frequently Asked Questions">
        <div className="container-page">
          <div className="mb-8 text-center">
            <h2 className="text-3xl md:text-4xl font-extrabold">Frequently Asked Questions</h2>
          </div>
          <FaqAccordion items={faqData} />
        </div>
      </section>

      <CTASection />
    </>
  );
}
