"use client";

import React, { useState, useMemo, useCallback } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import { ProgramCard, Program } from '@/components/ProgramCard';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import Link from 'next/link';
import { FiChevronLeft, FiChevronRight } from 'react-icons/fi';

interface SkillsSliderProps {
  programs: (Program & { price_start?: string; start_date?: string; created_at?: string })[];
}

type Tab = 'all' | 'flagship' | 'upcoming' | 'newest' | 'ongoing';

export const SkillsSlider: React.FC<SkillsSliderProps> = ({ programs }) => {
  const [activeTab, setActiveTab] = useState<Tab>('all');
  const [emblaRef, emblaApi] = useEmblaCarousel({ align: 'start', loop: false });
  const containerRef = React.useRef<HTMLDivElement>(null);

  const scrollPrev = useCallback(() => emblaApi?.scrollPrev(), [emblaApi]);
  const scrollNext = useCallback(() => emblaApi?.scrollNext(), [emblaApi]);

  const filteredPrograms = useMemo(() => {
    const now = new Date();
    switch (activeTab) {
      case 'all':
        return programs;
      case 'flagship':
        return programs.filter(p => p.is_flagship);
      case 'upcoming':
        return programs.filter(p => p.start_date && new Date(p.start_date) > now).sort((a,b) => new Date(a.start_date!).getTime() - new Date(b.start_date!).getTime());
      case 'newest':
        return [...programs].sort((a,b) => (b.created_at ? new Date(b.created_at).getTime() : b.id) - (a.created_at ? new Date(a.created_at).getTime() : a.id));
      case 'ongoing':
        return programs.filter(p => !p.start_date || new Date(p.start_date) <= now);
      default:
        return programs;
    }
  }, [programs, activeTab]);

  useGSAP(() => {
    if (!containerRef.current) return;
    gsap.fromTo(containerRef.current.querySelectorAll('.slider-card'),
      { opacity: 0, y: 16 },
      { opacity: 1, y: 0, stagger: 0.08, duration: 0.4, clearProps: 'all' }
    );
  }, { scope: containerRef, dependencies: [activeTab] });

  const tabs: { id: Tab; label: string }[] = [
    { id: 'all', label: 'All Skills' },
    { id: 'flagship', label: 'Flagship' },
    { id: 'upcoming', label: 'Upcoming' },
    { id: 'newest', label: 'Newest' },
    { id: 'ongoing', label: 'Ongoing' },
  ];

  return (
    <section className="py-16 bg-[hsl(var(--card))] border-y border-[hsl(var(--border))]" ref={containerRef}>
      <div className="container-page">
        <div className="mb-8 flex flex-col items-center text-center">
          <h2 className="text-3xl md:text-4xl font-extrabold mb-4">Skill Up Programs</h2>

          <div className="inline-flex flex-wrap justify-center gap-1.5 bg-[hsl(var(--muted))] p-1 rounded-full border border-[hsl(var(--border))]">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 sm:px-5 py-2 rounded-full text-sm font-semibold transition-all duration-200 ${
                  activeTab === tab.id
                    ? 'bg-[hsl(var(--card))] text-[hsl(var(--foreground))] shadow-sm'
                    : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredPrograms.length === 0 ? (
          <div className="text-center py-10">
            <p className="text-[hsl(var(--muted-foreground))]">No skill programs found in this category right now.</p>
            <Link href="/skill-up" className="text-[hsl(var(--primary))] hover:underline mt-2 inline-block font-medium">View all skills</Link>
          </div>
        ) : (
          <div className="relative">
            <div className="flex justify-end gap-2 mb-3">
              <button
                type="button"
                onClick={scrollPrev}
                aria-label="Previous skills"
                className="btn-outline p-2 rounded-full"
              >
                <FiChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={scrollNext}
                aria-label="Next skills"
                className="btn-outline p-2 rounded-full"
              >
                <FiChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-hidden" ref={emblaRef}>
              <div className="flex gap-4 md:gap-6 py-2">
                {filteredPrograms.map((program) => (
                  <div key={program.id} className="slider-card flex-[0_0_88%] sm:flex-[0_0_58%] md:flex-[0_0_46%] lg:flex-[0_0_31%] min-w-0">
                    <ProgramCard program={program} basePath="/skill-up" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="text-center mt-8">
          <Link href="/skill-up" className="btn-outline no-underline hover:no-underline">View All Skills</Link>
        </div>
      </div>
    </section>
  );
};
