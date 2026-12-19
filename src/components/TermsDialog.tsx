"use client";

import { useEffect, useId, useRef } from "react";
import { TERMS_SECTIONS, TERMS_TITLE } from "@/lib/terms";

function getFocusable(root: HTMLElement) {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex !== -1);
}

export function TermsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = getFocusable(dialogRef.current);
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013] text-[#e4e4e7] shadow-[0_16px_48px_rgba(0,0,0,0.45)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#1f1f23] px-4 py-3 sm:px-5">
          <h2 id={titleId} className="pr-2 text-[15px] font-semibold leading-snug text-[#f4f4f5]">
            {TERMS_TITLE}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close terms"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#2e2e33] text-lg leading-none text-[#e4e4e7] hover:border-zinc-400"
          >
            ×
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain px-4 py-4 text-[13px] leading-relaxed text-[#a1a1aa] sm:px-5">
          {TERMS_SECTIONS.map((section) => (
            <p
              key={section.n}
              className={`mb-3 last:mb-0 ${section.emphasize ? "font-bold uppercase text-[#e4e4e7]" : ""}`}
            >
              {section.n}. {section.text}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
