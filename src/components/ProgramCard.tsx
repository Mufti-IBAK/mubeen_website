"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { FiArrowRight, FiClock } from "react-icons/fi";

export interface Program {
  id: number;
  title: string;
  slug: string;
  description: string;
  image_url: string;
  tags: string[] | null;
  duration: string;
  is_flagship: boolean;
  price_start?: string;
  enrollment_deadline?: string;
  max_slots?: number | null;
  paid_count?: number;
}

interface ProgramCardProps {
  program: Program;
  basePath?: string;
}

export const ProgramCard: React.FC<ProgramCardProps> = ({
  program,
  basePath = "/programs",
}) => {
  const tags = (program.tags ?? []).slice(0, 3);

  const now = new Date();
  const deadlineAt = program.enrollment_deadline
    ? new Date(program.enrollment_deadline)
    : null;
  const isDeadlinePassed = !!deadlineAt && deadlineAt.getTime() < now.getTime();

  const maxSlots = program.max_slots ?? null;
  const paidCount = program.paid_count ?? 0;
  const isFull = maxSlots !== null && paidCount >= maxSlots;
  const slotsLeft =
    maxSlots !== null ? Math.max(0, maxSlots - paidCount) : null;

  const detailHref = `${basePath}/${program.slug}`;

  return (
    <article className="group flex flex-col h-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--card-foreground))] shadow-sm overflow-hidden transition-all duration-300 hover:shadow-md hover:-translate-y-0.5">
      <Link href={detailHref} className="relative block w-full aspect-[16/10] overflow-hidden bg-[hsl(var(--muted))]">
        <Image
          src={program.image_url || "/mosaic.jpg"}
          alt={`Cover image for ${program.title}`}
          fill
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
          className="object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />

        {/* Status Badges */}
        <div className="absolute top-3 left-3 flex flex-wrap gap-1.5 z-10">
          {program.is_flagship && (
            <span className="px-2.5 py-1 text-[11px] font-bold tracking-wider uppercase bg-[hsl(var(--primary))] text-white rounded-md shadow-sm">
              Flagship
            </span>
          )}
          {isDeadlinePassed ? (
            <span className="px-2.5 py-1 text-[11px] font-bold tracking-wider uppercase bg-destructive text-destructive-foreground rounded-md shadow-sm">
              Closed
            </span>
          ) : isFull ? (
            <span className="px-2.5 py-1 text-[11px] font-bold tracking-wider uppercase bg-destructive text-destructive-foreground rounded-md shadow-sm">
              Full
            </span>
          ) : slotsLeft !== null && slotsLeft <= 5 ? (
            <span className="px-2.5 py-1 text-[11px] font-bold tracking-wider uppercase bg-amber-500 text-white rounded-md shadow-sm">
              {slotsLeft} {slotsLeft === 1 ? "Slot" : "Slots"} Left
            </span>
          ) : null}
        </div>
      </Link>

      <div className="flex flex-col flex-1 p-5">
        <div className="flex items-center justify-between gap-2 text-xs text-[hsl(var(--muted-foreground))] mb-2">
          {program.duration && (
            <span className="inline-flex items-center gap-1 font-medium">
              <FiClock className="h-3.5 w-3.5" />
              {program.duration}
            </span>
          )}
          {program.price_start && (
            <span className="font-bold text-sm text-[hsl(var(--primary))]">
              {program.price_start}
            </span>
          )}
        </div>

        <Link href={detailHref} className="no-underline hover:no-underline">
          <h3 className="text-lg font-bold font-heading text-[hsl(var(--foreground))] group-hover:text-[hsl(var(--primary))] transition-colors line-clamp-2">
            {program.title}
          </h3>
        </Link>

        {program.description && (
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))] line-clamp-2 flex-1">
            {program.description}
          </p>
        )}

        {tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="px-2.5 py-0.5 text-[11px] font-medium rounded-full bg-[hsl(var(--secondary))] text-[hsl(var(--secondary-foreground))]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        <div className="mt-4 pt-3 border-t border-[hsl(var(--border))]">
          <Link
            href={detailHref}
            className="btn-primary w-full justify-between no-underline hover:no-underline"
          >
            <span>{isDeadlinePassed || isFull ? "View Details" : "Learn More & Enroll"}</span>
            <FiArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </article>
  );
};
