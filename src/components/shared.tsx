"use client";

// Pieces shared by the Walls page (/) and the Walls Chain page (/chain):
// logo, icons, the password gate, and the "Updated hh:mm:ss ET" formatter.

import { useEffect, useState } from "react";

export const PASSWORD = "arete2026";
const STORAGE_KEY = "arete-unlocked";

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

// Password gate state (client-side, same localStorage flag as before).
export function useGate() {
  const [unlocked, setUnlocked] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY) === "true") setUnlocked(true);
  }, []);

  const unlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (password === PASSWORD) {
      setUnlocked(true);
      localStorage.setItem(STORAGE_KEY, "true");
      setError("");
    } else {
      setError("Wrong password");
    }
  };

  const lock = () => {
    setUnlocked(false);
    localStorage.removeItem(STORAGE_KEY);
  };

  return { unlocked, password, setPassword, error, unlock, lock };
}

export function GateScreen({
  password,
  setPassword,
  error,
  onSubmit,
}: {
  password: string;
  setPassword: (v: string) => void;
  error: string;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center p-6">
      <form onSubmit={onSubmit} className="bg-[#111] p-8 rounded-2xl border border-zinc-800 w-full max-w-sm">
        <div className="flex flex-col items-center mb-6">
          <HelmetLogo className="w-20 h-20" />
          <h1 className="text-3xl font-extrabold mt-3">Alpha Chasers</h1>
          <div className="text-xs text-zinc-500 tracking-[0.25em] mt-1">OPTIONS WALL FINDER &bull; V3</div>
        </div>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          className="w-full px-4 py-3 bg-[#0a0a0a] text-white rounded-xl border border-zinc-700 focus:outline-none focus:border-[#5BD75B]"
          autoFocus
        />
        {error && <p className="text-[#EF4444] text-sm mt-2">{error}</p>}
        <button type="submit" className="w-full mt-4 bg-[#5BD75B] hover:bg-[#4cc44c] text-black py-3 rounded-xl font-bold">
          Unlock
        </button>
      </form>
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
