"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useLiveSync } from "@/hooks/useLiveSync";
import { FiDownload, FiExternalLink } from "react-icons/fi";

type ResourceRow = {
  id: number;
  title: string;
  description?: string | null;
  file_url: string;
  category?: string | null;
};

export default function ResourcesPage() {
  const [rows, setRows] = useState<ResourceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("resources")
      .select("id, title, description, file_url, category")
      .order("id", { ascending: false });
    setRows((data as ResourceRow[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useLiveSync(load);

  const categories = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      if (r.category && r.category.trim()) set.add(r.category.trim());
    });
    return ["All", ...Array.from(set).sort()];
  }, [rows]);

  const filtered = useMemo(() => {
    if (selectedCategory === "All") return rows;
    return rows.filter(
      (r) => (r.category || "").trim() === selectedCategory
    );
  }, [rows, selectedCategory]);

  return (
    <div className="bg-[hsl(var(--background))] pt-24 pb-24 min-h-screen">
      <div className="container-page space-y-8">
        <div className="text-center max-w-2xl mx-auto">
          <h1 className="text-3xl md:text-4xl font-extrabold text-[hsl(var(--foreground))]">
            Resource Library
          </h1>
          <p className="text-[hsl(var(--muted-foreground))] mt-2">
            Verified Islamic books, PDFs, and study materials curated for our students.
          </p>
        </div>

        {categories.length > 2 && (
          <div className="flex flex-wrap justify-center gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  selectedCategory === cat
                    ? "bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]"
                    : "bg-[hsl(var(--muted))] text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <p className="text-center text-[hsl(var(--muted-foreground))]">
            Loading resources…
          </p>
        ) : filtered.length === 0 ? (
          <p className="text-center text-[hsl(var(--muted-foreground))]">
            No resources found in this category yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map((r) => {
              const isPdf = /\.pdf($|\?)/i.test(r.file_url || "");
              return (
                <article
                  key={r.id}
                  className="card flex flex-col justify-between hover:shadow-md transition-shadow"
                >
                  <div className="card-body flex flex-col flex-1 gap-3">
                    <div className="flex items-start justify-between gap-2">
                      {r.category ? (
                        <span className="inline-flex items-center rounded-full bg-[hsl(var(--primary))]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[hsl(var(--primary))]">
                          {r.category}
                        </span>
                      ) : (
                        <span />
                      )}
                      <span className="text-[11px] uppercase tracking-wider font-medium text-[hsl(var(--muted-foreground))]">
                        {isPdf ? "PDF" : "External"}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-[hsl(var(--foreground))]">
                      {r.title}
                    </h3>
                    {r.description && (
                      <p className="text-sm text-[hsl(var(--muted-foreground))] flex-1">
                        {r.description}
                      </p>
                    )}
                    <a
                      href={r.file_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 btn-primary w-full flex items-center justify-center gap-2 text-center"
                    >
                      {isPdf ? (
                        <>
                          <FiDownload className="w-4 h-4" /> Download PDF
                        </>
                      ) : (
                        <>
                          <FiExternalLink className="w-4 h-4" /> Open Resource
                        </>
                      )}
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
