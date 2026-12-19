"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { GateScreen, HelmetLogo, LockIcon, SearchIcon, fmtAsOfET, useGate } from "@/components/shared";
import ChainLadder from "@/components/ChainLadder";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";

const NA = "\u2014";

// ---- formatting ----------------------------------------------------------
const fmtPx = (n: number | null | undefined) =>
  n === null || n === undefined ? NA : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (d: string) => `${MON[parseInt(d.slice(5, 7), 10) - 1]} ${parseInt(d.slice(8, 10), 10)}`;
const dteLabel = (e: { dte: number; tag: string }) => e.tag || (e.dte <= 1 ? `${e.dte}DTE` : "");

type Em = { daily: number | null; weekly: number | null; prevClose: number | null };
const numOrNull = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : null;
};

// Chain + expected moves. The chain comes from /api/chain; the daily/weekly expected moves and previous close
// come from /api/walls (same cached Polygon bundle). If /api/walls fails the ladder still renders, just without EM bands.
async function fetchChain(sym: string, exp?: string): Promise<{ ok: boolean; json: any; em: Em | null }> {
  const chainUrl = `/api/chain?symbol=${encodeURIComponent(sym)}&n=60${exp ? `&exp=${encodeURIComponent(exp)}` : ""}`;
  const wallsUrl = `/api/walls?symbol=${encodeURIComponent(sym)}`;
  const [res, wres] = await Promise.all([
    fetch(chainUrl, { cache: "no-store" }),
    fetch(wallsUrl, { cache: "no-store" }).catch(() => null),
  ]);
  const json = await res.json();
  let em: Em | null = null;
  try {
    if (wres && wres.ok) {
      const wj = await wres.json();
      em = { daily: numOrNull(wj.dailyMove), weekly: numOrNull(wj.weeklyMove), prevClose: numOrNull(wj.prevClose) };
    }
  } catch {
    // keep going without expected moves
  }
  return { ok: res.ok, json, em };
}

export default function ChainPage() {
  const { unlocked, password, setPassword, error: gateError, unlock, lock } = useGate();
  const [symbol, setSymbol] = useState("SPY");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const startedRef = useRef(false);

  const [em, setEm] = useState<Em | null>(null);

  // Request ids: a new search / expiration click starts a new id, so a slow older response
  // (manual or background) can't overwrite the newer one.
  const reqIdRef = useRef(0);
  const inFlightRef = useRef(false);

  const load = useCallback(async (sym: string, exp?: string) => {
    const s = sym.trim().toUpperCase();
    if (!s) return;
    const id = ++reqIdRef.current;
    inFlightRef.current = true;
    setLoading(true);
    setError("");
    try {
      // cache: "no-store" keeps the browser from reusing old responses; Vercel's CDN still shares results for ~15s.
      const { ok, json, em: newEm } = await fetchChain(s, exp);
      if (id !== reqIdRef.current) return;
      if (!ok) throw new Error(json.error || "Failed to fetch");
      setData(json);
      setEm(newEm);
      setSymbol(json.symbol || s);
    } catch (err: any) {
      if (id !== reqIdRef.current) return;
      setError(err.message);
      setData(null);
      setEm(null);
    } finally {
      if (id === reqIdRef.current) {
        inFlightRef.current = false;
        setLoading(false);
      }
    }
  }, []);

  // Background refresh of the symbol + expiration currently shown: no loading state / dimming,
  // and on error the last good table stays on screen.
  const shownSymbol: string = data?.symbol || "";
  const shownExp: string = data?.exp || "";
  const refreshChain = useCallback(async () => {
    if (!shownSymbol || inFlightRef.current) return;
    const id = reqIdRef.current;
    inFlightRef.current = true;
    try {
      const { ok, json, em: newEm } = await fetchChain(shownSymbol, shownExp || undefined);
      if (id !== reqIdRef.current || !ok || json.error) return;
      setData(json);
      if (newEm) setEm(newEm);
    } catch {
      // keep showing the last good data
    } finally {
      if (id === reqIdRef.current) inFlightRef.current = false;
    }
  }, [shownSymbol, shownExp]);


  useAutoRefresh(!!shownSymbol, refreshChain);

  // /chain?symbol=QQQ (e.g. a link from the Walls page) loads right after unlock
  useEffect(() => {
    if (!unlocked || startedRef.current) return;
    startedRef.current = true;
    const q = new URLSearchParams(window.location.search).get("symbol");
    if (q) {
      setSymbol(q.toUpperCase());
      load(q);
    }
  }, [unlocked, load]);

  const handleLock = () => {
    lock();
    setData(null);
    setEm(null);
    startedRef.current = false;
  };

  if (!unlocked) {
    return <GateScreen password={password} setPassword={setPassword} error={gateError} onSubmit={unlock} />;
  }

  const spot: number = data?.spot ?? 0;
  const chg = spot && em?.prevClose ? spot - em.prevClose : null;
  const chgPct = chg !== null && em?.prevClose ? (chg / em.prevClose) * 100 : null;
  const chgCls = chg === null ? "" : chg > 0 ? "text-[#5BD75B]" : chg < 0 ? "text-[#EF4444]" : "text-[#a1a1aa]";
  const chgText =
    chg === null || chgPct === null ? "" : `${chg >= 0 ? "+" : "\u2212"}${Math.abs(chg).toFixed(2)} (${chgPct >= 0 ? "+" : "\u2212"}${Math.abs(chgPct).toFixed(2)}%)`;

  return (
    <div className="flex flex-1 flex-col bg-[#09090b] text-[#f4f4f5] [font-variant-numeric:tabular-nums]">
      {/* Header */}
      <header className="grid h-[68px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-[#1c1c20] px-3 sm:grid-cols-[1fr_auto_1fr] sm:gap-3 sm:px-10">
        <div className="flex shrink-0 items-center gap-2 sm:min-w-0 sm:gap-3">
          <HelmetLogo className="h-8 w-8 shrink-0 sm:h-9 sm:w-9" />
          <div className="min-w-0">
            <div className="whitespace-nowrap text-[15px] font-bold leading-none tracking-[-0.03em] sm:truncate sm:text-[22px] sm:tracking-[-0.01em]">Alpha Chasers</div>
            <div className="mt-[5px] hidden whitespace-nowrap text-[9px] font-medium tracking-[0.18em] text-[#8b8b93] sm:block sm:text-[10.5px] sm:tracking-[0.24em]">
              OPTIONS WALL FINDER &bull; V3
            </div>
          </div>
        </div>
        <nav className="flex min-w-0 justify-center gap-2 overflow-x-auto text-[11px] font-medium [-ms-overflow-style:none] [scrollbar-width:none] sm:gap-7 sm:text-sm [&::-webkit-scrollbar]:hidden">
          <Link href="/" className="shrink-0 whitespace-nowrap border-b-2 border-transparent py-6 text-[#8b8b93] hover:text-[#e4e4e7]">
            Walls
          </Link>
          <span className="shrink-0 whitespace-nowrap border-b-2 border-[#5BD75B] py-6 text-[#f4f4f5]">Walls Chain</span>
          <Link href="/week" className="shrink-0 whitespace-nowrap border-b-2 border-transparent py-6 text-[#8b8b93] hover:text-[#e4e4e7]">
            Wall History
          </Link>
        </nav>
        <div className="flex justify-end">
          <button
            onClick={handleLock}
            aria-label="Lock"
            className="flex items-center gap-[7px] rounded-[9px] border border-[#2e2e33] px-3 py-[7px] text-[13px] font-medium text-[#e4e4e7] hover:border-zinc-400"
          >
            <LockIcon className="h-[13px] w-[13px]" />
            <span className="hidden sm:inline">Lock</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] px-4 pb-8 pt-5 sm:px-6">
        {/* Toolbar: search + expiration chips + spot */}
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              load(symbol);
            }}
            className="w-full lg:w-[340px] lg:shrink-0"
          >
            <div className="flex items-center gap-[10px] rounded-[11px] border border-[#27272b] bg-[#111114] p-[5px] pl-[14px] focus-within:border-zinc-500">
              <SearchIcon />
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                placeholder="Enter symbol (e.g. SPY)"
                className="min-w-0 flex-1 bg-transparent font-mono text-base font-semibold tabular-nums text-white outline-none placeholder:font-sans placeholder:text-zinc-600"
              />
              <button
                type="submit"
                disabled={loading}
                className="whitespace-nowrap rounded-lg bg-[#5BD75B] px-5 py-[10px] text-sm font-bold text-[#04140a] hover:bg-[#4cc44c] disabled:opacity-60"
              >
                {loading ? "Loading..." : "Look Up"}
              </button>
            </div>
          </form>

          {data && (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className="mr-0.5 hidden shrink-0 text-xs font-semibold uppercase tracking-[0.08em] text-[#8b8b93] sm:inline">Expiration</span>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5 sm:flex-nowrap sm:overflow-x-auto sm:pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {data.expirations.map((e: any) => {
                  const on = e.date === data.exp;
                  const lab = dteLabel(e);
                  return (
                    <button
                      key={e.date}
                      onClick={() => !on && load(data.symbol, e.date)}
                      disabled={loading}
                      className={`shrink-0 whitespace-nowrap rounded-[6px] border px-1.5 py-1.5 font-mono text-[12px] font-semibold tabular-nums sm:text-[13px] ${
                        on
                          ? "border-[rgba(91,215,91,0.6)] bg-[rgba(91,215,91,0.1)] text-[#5BD75B]"
                          : "border-[#27272b] bg-[#111114] text-[#c4c4cb] hover:border-zinc-500"
                      }`}
                    >
                      {shortDate(e.date)}
                      {lab && <small className={`ml-[6px] font-medium ${on ? "text-[#8fdc8f]" : "text-[#8b8b93]"}`}>{lab}</small>}
                    </button>
                  );
                })}
              </div>
              <div className="ml-auto hidden shrink-0 items-baseline gap-[10px] pl-2 text-[13px] text-[#8b8b93] lg:flex">
                <span className="font-mono">{data.symbol}</span> spot <b className="font-mono text-[22px] font-bold tabular-nums tracking-[-0.02em] text-white">{fmtPx(spot)}</b>
                {chgText && <span className={`font-mono text-[13px] font-semibold tabular-nums ${chgCls}`}>{chgText}</span>}
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-[#EF4444]/60 bg-red-950/40 p-4 text-center text-red-300">{error}</div>
        )}

        {!data && !error && (
          <div className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-6 py-16 text-center text-[#8b8b93]">
            Enter a symbol and press <b className="text-[#e4e4e7]">Look Up</b> to load its options chain.
          </div>
        )}

        {data && (
          <>
            {/* Mobile: spot + updated */}
            <div className="mb-3 flex items-baseline justify-between gap-2 text-[12px] text-[#8b8b93] lg:hidden">
              <span className="whitespace-nowrap">
                <span className="font-mono">{data.symbol}</span> spot <b className="ml-1 font-mono text-base font-bold tabular-nums text-white">{fmtPx(spot)}</b>
                {chgText && <span className={`ml-1.5 font-mono text-[11px] font-semibold tabular-nums tracking-[-0.02em] ${chgCls}`}>{chgText}</span>}
              </span>
              <span className="whitespace-nowrap font-mono text-[10px] tabular-nums tracking-[-0.02em] text-[#71717a]">
                Updated {fmtAsOfET(data.asOf)}
                {data.source === "unusualwhales" && <span className="ml-1 text-[#F5A524]">&middot; UW backup</span>}
              </span>
            </div>

            <div className={`transition-opacity ${loading ? "opacity-60" : ""}`}>
              <ChainLadder data={data} em={em} />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
