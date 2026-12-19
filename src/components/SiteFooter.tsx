"use client";

import { useEffect, useId, useRef, useState } from "react";

const DISCLAIMER_TITLE = "Disclaimer & Limitation of Liability";

const DISCLAIMER_PARAGRAPHS = [
  "This site is a preview and demonstration build. All data, levels, walls, expected moves, charts, calculations and any other information shown, including information drawn from live or third-party market data feeds, may be delayed, incomplete, inaccurate or wrong, and must not be relied on as real or accurate data.",
  "Nothing on this site is financial, investment, trading, tax or legal advice, or a recommendation or solicitation to buy or sell any security, option or other instrument. Trading stocks and options involves substantial risk of loss and is not suitable for everyone. Past results do not guarantee future results. You are solely responsible for your own trading and investment decisions; consult a licensed financial professional before acting.",
  'The site and all content are provided "as is" and "as available," without warranties of any kind, express or implied, including accuracy, completeness, timeliness, availability, merchantability or fitness for a particular purpose. Third-party data, services and integrations are outside our control.',
  "To the fullest extent permitted by law, Sigomi and its developers, and the site operator, are not liable for any loss or damage of any kind, direct, indirect, incidental or consequential, including trading losses or lost profits, arising from use of or reliance on this site or its content, errors, omissions, interruptions or delays.",
  "By using this site you accept this disclaimer. Content may change or be removed at any time without notice.",
];

function getFocusable(root: HTMLElement) {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex !== -1);
}

export function SiteFooter() {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const trigger = triggerRef.current;
    closeRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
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
      (trigger ?? previouslyFocused)?.focus();
    };
  }, [open]);

  return (
    <>
      <footer className="mt-auto border-t border-[#1c1c20] px-4 py-3 text-center text-[11px] leading-relaxed text-[#71717a]">
        <span>Powered by Sigomi</span>
        <span className="mx-2 text-[#3f3f46]" aria-hidden="true">
          ·
        </span>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen(true)}
          className="underline decoration-[#3f3f46] underline-offset-2 hover:text-[#a1a1aa]"
        >
          Disclaimer
        </button>
      </footer>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6">
          <div
            className="absolute inset-0 bg-black/70"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013] text-[#e4e4e7] shadow-[0_16px_48px_rgba(0,0,0,0.45)]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#1f1f23] px-4 py-3 sm:px-5">
              <h2 id={titleId} className="pr-2 text-[15px] font-semibold leading-snug text-[#f4f4f5]">
                {DISCLAIMER_TITLE}
              </h2>
              <button
                ref={closeRef}
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close disclaimer"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#2e2e33] text-lg leading-none text-[#e4e4e7] hover:border-zinc-400"
              >
                ×
              </button>
            </div>
            <div className="overflow-y-auto overscroll-contain px-4 py-4 text-[13px] leading-relaxed text-[#a1a1aa] sm:px-5">
              {DISCLAIMER_PARAGRAPHS.map((paragraph) => (
                <p key={paragraph.slice(0, 32)} className="mb-3 last:mb-0">
                  {paragraph}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
