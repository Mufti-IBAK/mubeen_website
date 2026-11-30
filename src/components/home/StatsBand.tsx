"use client";

import React, { useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

interface StatsBandProps {
  studentCount?: number;
  programCount?: number;
}

export const StatsBand: React.FC<StatsBandProps> = ({
  studentCount,
  programCount,
}) => {
  const stats = [
    { label: "Years of Service", value: "5+" },
    {
      label: "Registered Learners",
      value: studentCount && studentCount > 0 ? `${studentCount}+` : "50+",
    },
    {
      label: "Active Courses",
      value: programCount && programCount > 0 ? String(programCount) : "5+",
    },
    { label: "Weekly Sessions", value: "5+" },
  ];
  const root = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    gsap.registerPlugin(ScrollTrigger);
    const items = root.current?.querySelectorAll('.sb-item');
    if (items && items.length) {
      gsap.from(items, {
        opacity: 0,
        y: 10,
        duration: 0.5,
        stagger: 0.08,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: root.current as Element,
          start: 'top 85%',
          once: true,
        },
      });
    }
  }, { scope: root });

  return (
    <section ref={root} className="py-8 bg-gradient-to-r from-sky-50 via-blue-50 to-indigo-50 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800/80 border-y border-[hsl(var(--border))]">
      <div className="container-page">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {stats.map((s) => (
            <div key={s.label} className="sb-item rounded-xl bg-[hsl(var(--card))]/85 backdrop-blur px-5 py-6 border border-[hsl(var(--border))] shadow-sm text-center">
              <div className="text-2xl md:text-3xl font-extrabold text-sky-700 dark:text-sky-400">{s.value}</div>
              <div className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">{s.label}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
