"use client";

import React, { useMemo, useState } from "react";
import type { FormSchema } from "./FormBuilder";

type RendererProps = {
  schema: FormSchema;
  onSubmit: (vals: Record<string, unknown>) => void;
  onSaveDraft?: (vals: Record<string, unknown>) => void;
  onChange?: (vals: Record<string, unknown>) => void;
  initialValues?: Record<string, any>;
  disabled?: boolean;
  submitLabel?: string;
};

export const FormRenderer: React.FC<RendererProps> = ({
  schema,
  onSubmit,
  onSaveDraft,
  onChange,
  initialValues,
  disabled,
  submitLabel,
}) => {
  const formRef = React.useRef<HTMLFormElement>(null);
  const [sectionError, setSectionError] = useState<string | null>(null);

  const collect = (): Record<string, unknown> => {
    const form = formRef.current;
    const out: Record<string, unknown> = {};
    if (!form) return out;
    const fd = new FormData(form);
    for (const [k, v] of fd.entries()) {
      if (Object.prototype.hasOwnProperty.call(out, k)) {
        const prev = out[k];
        out[k] = Array.isArray(prev) ? [...(prev as any[]), v] : [prev, v];
      } else {
        out[k] = v;
      }
    }
    return out;
  };

  const labelClass = (f: { style?: { bold?: boolean; italic?: boolean; underline?: boolean } }) => {
    const base = "block text-sm font-medium mb-1.5 text-[hsl(var(--foreground))]";
    const bold = f.style?.bold ? " font-bold" : "";
    const italic = f.style?.italic ? " italic" : "";
    const underline = f.style?.underline ? " underline" : "";
    return base + bold + italic + underline;
  };

  // Group fields into sections (like Google Forms)
  const sections = useMemo(() => {
    const out: { id: string; title: string; description?: string; fields: any[] }[] = [];
    let current: { id: string; title: string; description?: string; fields: any[] } | null = null;
    for (const f of schema.fields) {
      if (f.type === "section") {
        current = { id: f.id, title: f.label || schema.title || "Section", description: f.description, fields: [] };
        out.push(current);
      } else {
        if (!current) {
          current = { id: "section-auto", title: schema.title || "Section", fields: [] };
          out.push(current);
        }
        current.fields.push(f);
      }
    }
    return out;
  }, [schema.fields, schema.title]);

  const [idx, setIdx] = useState(0);
  const atStart = idx === 0;
  const atEnd = idx === Math.max(sections.length - 1, 0);

  const validateSection = (sectionIndex: number): boolean => {
    const sec = sections[sectionIndex];
    if (!sec) return true;
    const vals = collect();
    for (const f of sec.fields) {
      if (!f.required) continue;
      const val = vals[f.id];
      const empty =
        val === undefined ||
        val === null ||
        (typeof val === "string" && val.trim() === "") ||
        (Array.isArray(val) && val.length === 0);
      if (empty) {
        setSectionError(`Please complete the required field: "${f.label || f.id}"`);
        const el = formRef.current?.querySelector<HTMLElement>(`[name="${CSS.escape(f.id)}"]`);
        el?.focus();
        return false;
      }
    }
    setSectionError(null);
    return true;
  };

  const handleNext = () => {
    if (!validateSection(idx)) return;
    setIdx((v) => Math.min(sections.length - 1, v + 1));
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    for (let s = 0; s < sections.length; s++) {
      if (!validateSection(s)) {
        setIdx(s);
        return;
      }
    }
    setSectionError(null);
    onSubmit(collect());
  };

  const fieldInputClass =
    "input bg-white dark:bg-[hsl(var(--muted))] border-[hsl(var(--border))] min-h-[42px]";

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      className="space-y-6"
      aria-label={schema.title || "Registration form"}
    >
      <div role="heading" aria-level={2}>
        <h2 className="text-2xl font-bold text-[hsl(var(--foreground))]">{schema.title}</h2>
        {schema.description && (
          <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]" id="form-description">
            {schema.description}
          </p>
        )}
        {sections.length > 1 && (
          <div className="mt-3 flex items-center gap-2 text-xs text-[hsl(var(--muted-foreground))]">
            <span>Step {idx + 1} of {sections.length}</span>
            <div className="flex-1 h-1.5 rounded-full bg-[hsl(var(--muted))] overflow-hidden">
              <div
                className="h-full bg-[hsl(var(--primary))] transition-all duration-300"
                style={{ width: `${((idx + 1) / sections.length) * 100}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {sectionError && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          {sectionError}
        </div>
      )}

      {sections.map((sec, sIdx) => (
        <div
          key={sec.id}
          role="region"
          aria-label={`Form section: ${sec.title}`}
          aria-hidden={sIdx !== idx}
          style={{ display: sIdx === idx ? "block" : "none" }}
        >
          {sections.length > 1 && (
            <div className="pt-2 pb-1 border-b border-[hsl(var(--border))]">
              <h3 className="text-lg font-semibold text-[hsl(var(--foreground))]" id={`section-${sIdx}-heading`}>
                {sec.title}
              </h3>
              {sec.description && (
                <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]" id={`section-${sIdx}-description`}>
                  {sec.description}
                </p>
              )}
            </div>
          )}

          <div className="mt-4 space-y-5">
            {sec.fields.map((f) => {
              const iv = initialValues || {};
              const v = iv[f.id];
              const inputId = `fr-${f.id}`;
              return (
                <div key={f.id}>
                  <label className={labelClass(f)} htmlFor={inputId}>
                    {f.label} {f.required && <span className="text-red-500">*</span>}
                  </label>
                  {f.description && (
                    <p className="-mt-1 mb-2 text-xs text-[hsl(var(--muted-foreground))]">{f.description}</p>
                  )}

                  {f.type === "textarea" ? (
                    <textarea
                      id={inputId}
                      name={f.id}
                      required={!!f.required}
                      disabled={!!disabled}
                      placeholder={f.placeholder || ""}
                      defaultValue={typeof v === "string" ? v : ""}
                      onChange={() => {
                        setSectionError(null);
                        onChange?.(collect());
                      }}
                      className={`${fieldInputClass} min-h-[110px]`}
                    />
                  ) : f.type === "select" ? (
                    <select
                      id={inputId}
                      name={f.id}
                      required={!!f.required}
                      disabled={!!disabled}
                      defaultValue={typeof v === "string" ? v : ""}
                      onChange={() => {
                        setSectionError(null);
                        onChange?.(collect());
                      }}
                      className={fieldInputClass}
                    >
                      <option value="">{f.placeholder || "Select an option..."}</option>
                      {(f.options || []).map((o: string) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : f.type === "checkbox" || f.type === "radio" ? (
                    <div className="flex gap-2.5 flex-wrap">
                      {(f.options || []).map((o: string) => (
                        <label
                          key={o}
                          className="inline-flex items-center gap-2.5 min-h-[44px] px-3.5 py-2 rounded-lg border border-[hsl(var(--border))] bg-white dark:bg-[hsl(var(--muted))] text-sm text-[hsl(var(--foreground))] cursor-pointer hover:border-[hsl(var(--primary))] transition-colors"
                        >
                          <input
                            type={f.type}
                            name={f.id}
                            value={o}
                            disabled={!!disabled}
                            defaultChecked={Array.isArray(v) ? v.includes(o) : v === o}
                            onChange={() => {
                              setSectionError(null);
                              onChange?.(collect());
                            }}
                            className="h-4 w-4 accent-[hsl(var(--primary))]"
                          />
                          <span>{o}</span>
                        </label>
                      ))}
                    </div>
                  ) : f.type === "file" ? (
                    <input
                      id={inputId}
                      type="file"
                      name={f.id}
                      required={!!f.required}
                      disabled={!!disabled}
                      onChange={() => onChange?.(collect())}
                      className="block w-full text-sm text-[hsl(var(--foreground))]"
                    />
                  ) : f.type === "datetime" || f.type === "datetime-local" ? (
                    <input
                      id={inputId}
                      type="datetime-local"
                      name={f.id}
                      required={!!f.required}
                      disabled={!!disabled}
                      defaultValue={typeof v === "string" ? v : ""}
                      onChange={() => {
                        setSectionError(null);
                        onChange?.(collect());
                      }}
                      className={fieldInputClass}
                    />
                  ) : f.type === "time" ? (
                    <input
                      id={inputId}
                      type="time"
                      name={f.id}
                      required={!!f.required}
                      disabled={!!disabled}
                      defaultValue={typeof v === "string" ? v : ""}
                      onChange={() => {
                        setSectionError(null);
                        onChange?.(collect());
                      }}
                      className={fieldInputClass}
                    />
                  ) : (
                    <input
                      id={inputId}
                      type={f.type}
                      name={f.id}
                      required={!!f.required}
                      disabled={!!disabled}
                      placeholder={f.placeholder || ""}
                      defaultValue={typeof v === "string" || typeof v === "number" ? String(v) : ""}
                      onChange={() => {
                        setSectionError(null);
                        onChange?.(collect());
                      }}
                      className={fieldInputClass}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <nav className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[hsl(var(--border))]" role="navigation" aria-label="Form navigation">
        <div className="flex items-center gap-2">
          {sections.length > 1 && (
            <button
              type="button"
              disabled={atStart}
              onClick={() => {
                setSectionError(null);
                setIdx((v) => Math.max(0, v - 1));
              }}
              className="btn-outline disabled:opacity-50"
              aria-label="Go to previous section"
            >
              Back
            </button>
          )}
          {onSaveDraft && (
            <button
              type="button"
              className="btn-outline"
              onClick={() => onSaveDraft(collect())}
              aria-label="Save your progress and continue later"
            >
              Save & Continue Later
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!atEnd ? (
            <button
              type="button"
              onClick={handleNext}
              className="btn-primary px-6"
              aria-label="Go to next section"
            >
              Next Section
            </button>
          ) : (
            <button
              type="submit"
              disabled={!!disabled}
              className="btn-primary px-6"
              aria-label={submitLabel || "Submit registration"}
            >
              {disabled ? (
                <span className="inline-flex items-center gap-2">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  Submitting…
                </span>
              ) : (
                submitLabel || "Submit Registration"
              )}
            </button>
          )}
        </div>
      </nav>
    </form>
  );
};
