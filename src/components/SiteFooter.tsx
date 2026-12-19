"use client";

import { useState } from "react";
import { TermsDialog } from "@/components/TermsDialog";

export function SiteFooter() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <footer className="mt-auto border-t border-[#1c1c20] px-4 py-3 text-center text-[11px] leading-relaxed text-[#71717a]">
        <span>Powered by Sigomi</span>
        <span className="mx-2 text-[#3f3f46]" aria-hidden="true">
          ·
        </span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="underline decoration-[#3f3f46] underline-offset-2 hover:text-[#a1a1aa]"
        >
          Terms & Disclaimer
        </button>
      </footer>
      <TermsDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
