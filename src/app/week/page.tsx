"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// "This Week" page: the wall band chart for one ticker. Same lookup behavior as the Walls page
// (/week?symbol=QQQ loads right after unlock; otherwise the last ticker looked up is restored),
// and the same 15-second auto refresh.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { GateScreen, HelmetLogo, LockIcon, SearchIcon, fmtAsOfET, useGate } from "@/components/shared";
import { ThisWeekCard } from "@/components/WeekBand";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { loadLastSymbol, saveLastSymbol, type WallHistory } from "@/lib/wallHistory";
import type { CloseWeek } from "@/lib/closeWeek";

export default function WeekPage() {
  const { unlocked, password, setPassword, error: gateError, unlock, lock } = useGate();
  const [symbol, setSymbol] = useState("SPY");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const startedRef = useRef(false);

  // One request at a time; each new search gets a new id so a slow older response can't overwrite it.
  const reqIdRef = useRef(0);
  const inFlightRef = useRef(false);

  const load = useCallback(async (symRaw: string) => {
    const sym = symRaw.trim().toUpperCase();
    if (!sym) return;
    const id = ++reqIdRef.current;
    inFlightRef.current = true;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/walls?symbol=${encodeURIComponent(sym)}`, { cache: "no-store" });
      const json = await res.json();
      if (id !== reqIdRef.current) return;
      if (!res.ok) throw new Error(json.error || "Failed to fetch");
      setData(json);
      setSymbol(String(json.symbol || sym));
      saveLastSymbol(String(json.symbol || sym));
    } catch (err: any) {
      if (id !== reqIdRef.current) return;
      setError(err.message);
      setData(null);
    } finally {
      if (id === reqIdRef.current) {
        inFlightRef.current = false;
        setLoading(false);
      }
    }
  }, []);

  const fetchWeek = (e?: React.FormEvent) => {
    e?.preventDefault();
    load(symbol);
  };

  // Background refresh of the symbol currently shown: no loading state; on error the last good chart stays.
  const loadedSymbol: string = data?.symbol || "";
  const refresh = useCallback(async () => {
    if (!loadedSymbol || inFlightRef.current) return;
    const id = reqIdRef.current;
    inFlightRef.current = true;
    try {
      const res = await fetch(`/api/walls?symbol=${encodeURIComponent(loadedSymbol)}`, { cache: "no-store" });
      const json = await res.json();
      if (id !== reqIdRef.current || !res.ok || json.error) return;
      setData(json);
    } catch {
      // keep showing the last good data
    } finally {
      if (id === reqIdRef.current) inFlightRef.current = false;
    }
  }, [loadedSymbol]);

  useAutoRefresh(!!loadedSymbol, refresh);

  // /week?symbol=QQQ loads right after unlock; otherwise restore the last ticker.
  useEffect(() => {
    if (!unlocked || startedRef.current) return;
    startedRef.current = true;
    const q = new URLSearchParams(window.location.search).get("symbol");
    const sym = q ? q.toUpperCase() : loadLastSymbol();
    if (!sym) return;
    setSymbol(sym);
    load(sym);
  }, [unlocked, load]);

  const handleLock = () => {
    lock();
    setData(null);
    startedRef.current = false;
  };

  if (!unlocked) {
    return <GateScreen password={password} setPassword={setPassword} error={gateError} onSubmit={unlock} />;
  }

  const closeWeek: CloseWeek | undefined = data?.closeWeek;
  const history: WallHistory | undefined = data?.history;

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5] [font-variant-numeric:tabular-nums]">
      <header className="grid h-[68px] grid-cols-[auto_1fr_auto] items-center gap-3 border-b border-[#1c1c20] px-4 sm:grid-cols-[1fr_auto_1fr] sm:px-10">
        <div className="flex min-w-0 items-center gap-3">
          <HelmetLogo className="h-9 w-9 shrink-0 sm:h-[38px] sm:w-[38px]" />
          <div className="min-w-0">
            <div className="truncate text-base font-bold leading-none tracking-[-0.01em] sm:text-[22px]">Alpha Chasers</div>
            <div className="mt-[5px] hidden whitespace-nowrap text-[9px] font-medium tracking-[0.18em] text-[#8b8b93] sm:block sm:text-[10.5px] sm:tracking-[0.24em]">
              OPTIONS WALL FINDER &bull; V3
            </div>
          </div>
        </div>
        <nav className="flex justify-center gap-3 text-[13px] font-medium sm:gap-7 sm:text-sm">
          <Link href="/" className="whitespace-nowrap border-b-2 border-transparent py-6 text-[#8b8b93] hover:text-[#e4e4e7]">
            Walls
          </Link>
          <Link href="/chain" className="whitespace-nowrap border-b-2 border-transparent py-6 text-[#8b8b93] hover:text-[#e4e4e7]">
            Walls Chain
          </Link>
          <span className="whitespace-nowrap border-b-2 border-[#5BD75B] py-6 text-[#f4f4f5]">This Week</span>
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

      <main className="mx-auto w-full max-w-[1240px] px-4 pb-8 pt-5 sm:px-6">
        <div className="mb-4 flex items-center justify-between gap-4">
          <form onSubmit={fetchWeek} className="w-full sm:w-[380px]">
            <div className="flex items-center gap-[10px] rounded-[11px] border border-[#27272b] bg-[#111114] p-[5px] pl-[14px] focus-within:border-zinc-500">
              <SearchIcon />
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                placeholder="Enter symbol (e.g. SPY)"
                className="min-w-0 flex-1 bg-transparent text-base font-semibold text-white outline-none placeholder:text-zinc-600"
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
            <div className="hidden text-right text-[13px] text-[#8b8b93] sm:block">
              This Week / <b className="font-semibold text-[#e4e4e7]">{data.symbol}</b>
              {data.asOf && <div className="mt-[2px] text-[11px] text-[#71717a]">Updated {fmtAsOfET(data.asOf)}</div>}
            </div>
          )}
        </div>

        {error && <div className="mb-4 rounded-xl border border-[#EF4444]/60 bg-red-950/40 p-4 text-center text-red-300">{error}</div>}

        {!data && !error && (
          <div className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-6 py-16 text-center text-[#8b8b93]">
            Enter a symbol and press <b className="text-[#e4e4e7]">Look Up</b> to see its week.
          </div>
        )}

        {data && (
          <div className={`transition-opacity ${loading ? "opacity-60" : ""}`}>
            <div className="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px] text-[#8b8b93]">
              <span className="text-[15px] font-bold text-[#e4e4e7]">{data.symbol}</span>
              <span>
                spot <b className="ml-1 text-xl font-bold text-white">{Number.isFinite(parseFloat(data.spot)) ? parseFloat(data.spot).toFixed(2) : "\u2014"}</b>
              </span>
            </div>
            {closeWeek?.chart ? (
              <ThisWeekCard closeWeek={closeWeek} symbol={data.symbol} />
            ) : (
              <div className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-6 py-12 text-center text-[#8b8b93]">
                {history && !history.anchored
                  ? `No 7:00 AM baseline for ${data.symbol} yet today.`
                  : `No week history for ${data.symbol} yet.`}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
