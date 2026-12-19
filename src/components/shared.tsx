"use client";

// Pieces shared by the Walls page (/) and the Walls Chain page (/chain):
// logo, icons, the login gate, and the "Updated hh:mm:ss ET" formatter.

import { useEffect, useState } from "react";
import { TermsDialog } from "@/components/TermsDialog";
import { TERMS_TITLE, TERMS_VERSION } from "@/lib/terms";

export function HelmetLogo({ className = "w-12 h-12" }: { className?: string }) {
  return (
    <svg viewBox="0 0 847 847" className={className} aria-label="Alpha Chasers logo" role="img">
      <path
        fill="#5BD75B"
        fillRule="evenodd"
        d="M60 0 H787 Q827 0 831 40 L847 285 L748 440 L820 745 L730 847 H117 L28 745 L98 440 L0 285 L16 40 Q20 0 60 0 Z M91 160 L345 275 L424 397 L500 275 L755 160 L680 340 L510 397 L520 847 L327 847 L336 397 L165 340 Z"
      />
    </svg>
  );
}

export function LockIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="text-[#71717a] shrink-0">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export type GateState = {
  unlocked: boolean;
  password: string;
  setPassword: (v: string) => void;
  accepted: boolean;
  setAccepted: (v: boolean) => void;
  error: string;
  submitting: boolean;
  unlock: (e: React.FormEvent) => void;
  lock: () => void;
};

export function useGate(): GateState {
  const [unlocked, setUnlocked] = useState(false);
  const [password, setPassword] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/session", { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json()) as { authenticated?: boolean; termsVersion?: string };
        if (!cancelled && json.authenticated && json.termsVersion === TERMS_VERSION) {
          setUnlocked(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const unlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accepted || submitting) return;
    setSubmitting(true);
    setError("");
    fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password,
        accepted: true,
        termsVersion: TERMS_VERSION,
      }),
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(json.error || "Login failed");
        setUnlocked(true);
        setPassword("");
        setAccepted(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Login failed");
      })
      .finally(() => setSubmitting(false));
  };

  const lock = () => {
    fetch("/api/logout", { method: "POST" }).catch(() => {});
    setUnlocked(false);
    setAccepted(false);
    setPassword("");
  };

  return {
    unlocked,
    password,
    setPassword,
    accepted,
    setAccepted,
    error,
    submitting,
    unlock,
    lock,
  };
}

export function GateScreen({ gate }: { gate: GateState }) {
  const [termsOpen, setTermsOpen] = useState(false);

  return (
    <div className="flex flex-1 items-center justify-center bg-[#0a0a0a] p-6 text-white">
      <form onSubmit={gate.unlock} className="bg-[#111] p-8 rounded-2xl border border-zinc-800 w-full max-w-sm">
        <div className="flex flex-col items-center mb-6">
          <HelmetLogo className="w-20 h-20" />
          <h1 className="mt-3 text-3xl font-bold">Alpha Chasers</h1>
          <div className="text-xs text-zinc-500 tracking-[0.25em] mt-1">OPTIONS WALL FINDER &bull; V3</div>
        </div>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          value={gate.password}
          onChange={(e) => gate.setPassword(e.target.value)}
          placeholder="Password"
          className="w-full px-4 py-3 bg-[#0a0a0a] text-white rounded-xl border border-zinc-700 focus:outline-none focus:border-[#5BD75B]"
          autoFocus
        />
        <label className="mt-4 flex items-start gap-2 text-left text-[12px] leading-snug text-zinc-400">
          <input
            type="checkbox"
            required
            checked={gate.accepted}
            onChange={(e) => gate.setAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[#5BD75B]"
          />
          <span>
            I have read and agree to the{" "}
            <button
              type="button"
              onClick={() => setTermsOpen(true)}
              className="underline decoration-zinc-500 underline-offset-2 hover:text-white"
            >
              {TERMS_TITLE}
            </button>
          </span>
        </label>
        {gate.error && <p className="text-[#EF4444] text-sm mt-2">{gate.error}</p>}
        <button
          type="submit"
          disabled={!gate.accepted || gate.submitting}
          className="w-full mt-4 bg-[#5BD75B] hover:bg-[#4cc44c] text-black py-3 rounded-xl font-bold disabled:cursor-not-allowed disabled:opacity-50"
        >
          {gate.submitting ? "Unlocking..." : "Unlock"}
        </button>
      </form>
      <TermsDialog open={termsOpen} onClose={() => setTermsOpen(false)} />
    </div>
  );
}

// "11:25:03 PM ET" from an ISO timestamp (the API's asOf)
export function fmtAsOfET(iso: unknown): string {
  if (typeof iso !== "string") return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const t = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(d);
  return `${t} ET`;
}
