"use client";

import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useLiveSync } from "@/hooks/useLiveSync";
import Link from "next/link";

export default function AdminResourcesListPage() {
  const [items, setItems] = useState<
    Array<{ id: number; title: string; file_url: string; category?: string }>
  >([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("resources")
      .select("id, title, file_url, category")
      .order("id", { ascending: false });
    setItems((data as any[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useLiveSync(load);

  const remove = async (id: number) => {
    if (!confirm("Delete this resource?")) return;
    const { error } = await supabase.from("resources").delete().eq("id", id);
    if (error) {
      alert(`Failed to delete: ${error.message}`);
      return;
    }
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold font-heading text-[hsl(var(--foreground))]">
          Resources
        </h1>
        <Link href="/admin/resources/new" className="btn-primary">
          New Resource
        </Link>
      </div>
      <div className="card">
        <div className="card-body">
          {loading ? (
            <p className="text-[hsl(var(--muted-foreground))]">Loading…</p>
          ) : items.length === 0 ? (
            <p className="text-[hsl(var(--muted-foreground))]">
              No resources yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr className="text-[hsl(var(--muted-foreground))] border-b border-[hsl(var(--border))]">
                    <th className="py-2 pr-4">Title</th>
                    <th className="py-2 pr-4">Category</th>
                    <th className="py-2 pr-4">Link</th>
                    <th className="py-2 pr-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[hsl(var(--border))]">
                  {items.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 pr-4 font-medium">{r.title}</td>
                      <td className="py-3 pr-4">{r.category || "—"}</td>
                      <td className="py-3 pr-4">
                        <a
                          href={r.file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[hsl(var(--primary))] hover:underline text-xs"
                        >
                          Open Link ↗
                        </a>
                      </td>
                      <td className="py-3 pr-4 space-x-3 text-right whitespace-nowrap">
                        <Link
                          href={`/admin/resources/${r.id}`}
                          className="text-[hsl(var(--primary))] hover:underline"
                        >
                          Edit
                        </Link>
                        <button
                          onClick={() => remove(r.id)}
                          className="text-rose-600 hover:underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
