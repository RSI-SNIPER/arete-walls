"use client";

// Wall History (/week). This Week keeps the intraday band chart. Last Week and 1 Month
// read /api/week (saved snapshots + daily bars). /week?symbol=QQQ still loads after unlock.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { GateScreen, HelmetLogo, LockIcon, SearchIcon, fmtAsOfET, useGate } from "@/components/shared";
import { ThisWeekCard } from "@/components/WeekBand";
import { LastWeekPanel, MonthPanel } from "@/components/WallHistoryPanels";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { loadLastSymbol, saveLastSymbol, type WallHistory } from "@/lib/wallHistory";
import type { CloseWeek } from "@/lib/closeWeek";
import { parseRange, prettyRange, rangeMondays, rangeSpan, type HistoryView, type RangeId } from "@/lib/historyView";

const QUICK = ["SPY", "QQQ", "IWM"] as const;

const RANGE_COPY: Record<RangeId, { name: string; blurb: string }> = {
  this_week: {
    name: "This Week",
    blurb: "The band between the put wall and call wall, tracked from 7 AM to 4 PM ET each day. Rings mark moves of 0.5% of spot or more.",
  },
  last_week: {
    name: "Last Week",
    blurb: "The full week in review: how the walls shifted from 7 AM to 4 PM each day, where price finished versus the expected move, and which walls held.",
  },
  "1m": {
    name: "1 Month",
    blurb: "Four trading weeks side by side: Monday open to Friday close, how the call wall, put wall and HVL evolved, and whether each week stayed inside its weekly expected move.",
  },
};

type WallsPayload = {
  symbol?: string;
  asOf?: string;
  error?: string;
  closeWeek?: CloseWeek;
  history?: WallHistory;
};

type Pick = { symbol: string; range: RangeId; lookup: number };

function subscribeUrl(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

// Server snapshot is empty so hydration matches. After hydration the client snapshot
// supplies the URL symbol (or the last ticker looked up) and the range.
function readBoot() {
  const params = new URLSearchParams(window.location.search);
  const q = params.get("symbol");
  const sym = (q ? q.toUpperCase() : loadLastSymbol()) || "";
  return `${sym}\n${parseRange(params.get("range"))}`;
}

function useBoot(): { symbol: string; range: RangeId } {
  const raw = useSyncExternalStore(subscribeUrl, readBoot, () => "\nthis_week");
  const [symbol, range] = raw.split("\n");
  return { symbol: symbol || "", range: parseRange(range) };
}

function etToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function rangeLabel(range: RangeId) {
  const span = rangeSpan(rangeMondays(etToday(), range));
  return prettyRange(span.from, span.to);
}

export default function WeekPage() {
  const { unlocked, password, setPassword, error: gateError, unlock, lock } = useGate();
  const boot = useBoot();
  const [pick, setPick] = useState<Pick | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const symbol = pick?.symbol ?? boot.symbol;
  const range = pick?.range ?? boot.range;
  const lookup = pick?.lookup ?? 0;
  const input = draft ?? (symbol || "SPY");

  const [walls, setWalls] = useState<{ key: string; data: WallsPayload | null; error: string } | null>(null);
  const [hist, setHist] = useState<{ key: string; data: HistoryView | null; error: string } | null>(null);
  const wallsGen = useRef(0);
  const histGen = useRef(0);

  const wallsKey = unlocked && range === "this_week" && symbol ? `${symbol}|${lookup}` : "";
  const histKey = unlocked && range !== "this_week" && symbol ? `${symbol}|${range}|${lookup}` : "";

  useEffect(() => {
    if (!wallsKey) return;
    const my = ++wallsGen.current;
    const ac = new AbortController();
    const sym = wallsKey.slice(0, wallsKey.lastIndexOf("|"));
    fetch(`/api/walls?symbol=${encodeURIComponent(sym)}`, { cache: "no-store", signal: ac.signal })
      .then(async (res) => {
        const json = (await res.json()) as WallsPayload;
        if (my !== wallsGen.current) return;
        if (!res.ok) throw new Error(json.error || "Failed to fetch");
        setWalls({ key: wallsKey, data: json, error: "" });
        saveLastSymbol(String(json.symbol || sym));
      })
      .catch((err: unknown) => {
        if ((err instanceof Error && err.name === "AbortError") || my !== wallsGen.current) return;
        const message = err instanceof Error ? err.message : "Failed to fetch";
        setWalls({ key: wallsKey, data: null, error: message });
      });
    return () => ac.abort();
  }, [wallsKey]);

  useEffect(() => {
    if (!histKey) return;
    const my = ++histGen.current;
    const ac = new AbortController();
    const [sym, r] = histKey.split("|");
    fetch(`/api/week?symbol=${encodeURIComponent(sym)}&range=${r}`, { cache: "no-store", signal: ac.signal })
      .then(async (res) => {
        const json = (await res.json()) as HistoryView & { error?: string };
        if (my !== histGen.current) return;
        if (!res.ok) throw new Error(json.error || "Failed to load history");
        setHist({ key: histKey, data: json, error: "" });
        saveLastSymbol(sym);
      })
      .catch((err: unknown) => {
        if ((err instanceof Error && err.name === "AbortError") || my !== histGen.current) return;
        const message = err instanceof Error ? err.message : "Failed to load history";
        setHist({ key: histKey, data: null, error: message });
      });
    return () => ac.abort();
  }, [histKey]);

  const refresh = useCallback(async () => {
    if (!wallsKey) return;
    const my = ++wallsGen.current;
    const sym = wallsKey.slice(0, wallsKey.lastIndexOf("|"));
    try {
      const res = await fetch(`/api/walls?symbol=${encodeURIComponent(sym)}`, { cache: "no-store" });
      const json = (await res.json()) as WallsPayload;
      if (my !== wallsGen.current || !res.ok || json.error) return;
      setWalls({ key: wallsKey, data: json, error: "" });
    } catch {
      // keep the last good chart
    }
  }, [wallsKey]);

  useAutoRefresh(!!wallsKey && walls?.key === wallsKey && !!walls.data, refresh);

  useEffect(() => {
    if (!unlocked || !symbol) return;
    const params = new URLSearchParams();
    params.set("symbol", symbol);
    if (range !== "this_week") params.set("range", range);
    const next = `/week?${params.toString()}`;
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState(null, "", next);
    }
  }, [unlocked, symbol, range]);

  useEffect(() => {
    if (unlocked) document.title = "Wall History · Alpha Chasers";
  }, [unlocked]);

  const commit = (symRaw: string, nextRange = range) => {
    const sym = symRaw.trim().toUpperCase();
    if (!sym) return;
    setDraft(null);
    setPick({ symbol: sym, range: nextRange, lookup: lookup + (nextRange === range && sym === symbol ? 1 : 0) });
  };

  const handleLock = () => {
    lock();
    setPick(null);
    setDraft(null);
    setWalls(null);
    setHist(null);
  };

  if (!unlocked) {
    return <GateScreen password={password} setPassword={setPassword} error={gateError} onSubmit={unlock} />;
  }

  const wallsData = walls?.key === wallsKey ? walls.data : null;
  const wallsError = walls?.key === wallsKey ? walls.error : "";
  const wallsPending = !!wallsKey && walls?.key !== wallsKey;
  const histData = hist?.key === histKey ? hist.data : null;
  const histError = hist?.key === histKey ? hist.error : "";
  const histPending = !!histKey && hist?.key !== histKey;

  const closeWeek = wallsData?.closeWeek;
  const history = wallsData?.history;
  const dates = rangeLabel(range);
  const copy = RANGE_COPY[range];
  return (
    <div className="flex flex-1 flex-col overflow-x-hidden bg-[#09090b] text-[#f4f4f5] [font-variant-numeric:tabular-nums]">
      <header className="flex h-[68px] items-center gap-2 overflow-hidden border-b border-[#1c1c20] px-3 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:gap-3 sm:px-10">
        <div className="flex shrink-0 items-center gap-2 sm:min-w-0 sm:gap-3">
          <HelmetLogo className="h-8 w-8 shrink-0 sm:h-[38px] sm:w-[38px]" />
          <div className="min-w-0">
            <div className="whitespace-nowrap text-[15px] font-bold leading-none tracking-[-0.01em] sm:truncate sm:text-[22px]">Alpha Chasers</div>
            <div className="mt-[5px] hidden whitespace-nowrap text-[9px] font-medium tracking-[0.18em] text-[#8b8b93] sm:block sm:text-[10.5px] sm:tracking-[0.24em]">
              OPTIONS WALL FINDER &bull; V3
            </div>
          </div>
        </div>
        <nav className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto text-[11px] font-medium [-ms-overflow-style:none] [scrollbar-width:none] sm:justify-center sm:gap-7 sm:text-sm [&::-webkit-scrollbar]:hidden">
          <Link href="/" className="shrink-0 whitespace-nowrap border-b-2 border-transparent py-6 text-[#8b8b93] hover:text-[#e4e4e7]">
            Walls
          </Link>
          <Link href="/chain" className="shrink-0 whitespace-nowrap border-b-2 border-transparent py-6 text-[#8b8b93] hover:text-[#e4e4e7]">
            Walls Chain
          </Link>
          <span className="shrink-0 whitespace-nowrap border-b-2 border-[#5BD75B] py-6 text-[#f4f4f5]">Wall History</span>
        </nav>
        <div className="flex shrink-0 justify-end">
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

      <main className="mx-auto w-full min-w-0 max-w-[1240px] px-4 pb-10 pt-5 sm:px-6">
        <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="inline-grid max-w-full grid-cols-3 gap-1 rounded-2xl border border-[#2a2a30] bg-[#101013] p-1" role="tablist" aria-label="Wall history range">
            {(["this_week", "last_week", "1m"] as RangeId[]).map((id) => {
              const on = range === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setPick({ symbol, range: id, lookup })}
                  className={`min-w-0 rounded-xl px-2 py-2 text-left sm:px-3.5 ${on ? "border border-[#5BD75B]/80 bg-[#102113]" : "border border-transparent hover:bg-white/[0.03]"}`}
                >
                  <div className={`truncate text-[12.5px] font-semibold sm:text-[13.5px] ${on ? "text-[#5BD75B]" : "text-[#e4e4e7]"}`}>{RANGE_COPY[id].name}</div>
                  <div className="truncate font-mono text-[10px] tabular-nums text-[#71717a] sm:text-[11px]">{rangeLabel(id)}</div>
                </button>
              );
            })}
          </div>
          <div className="flex w-full min-w-0 flex-col gap-3 sm:items-end lg:w-auto">
            <div className="flex gap-2" role="group" aria-label="Ticker">
              {QUICK.map((t) => {
                const on = symbol === t;
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => commit(t)}
                    className={
                      on
                        ? "rounded-full bg-[#5BD75B] px-3.5 py-1.5 font-mono text-[13px] font-bold tabular-nums text-[#04140a]"
                        : "rounded-full border border-[#2e2e33] px-3.5 py-1.5 font-mono text-[13px] font-semibold tabular-nums text-[#d4d4d8] hover:border-zinc-500"
                    }
                  >
                    {t}
                  </button>
                );
              })}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commit(input);
              }}
              className="w-full sm:w-[340px]"
            >
              <div className="flex items-center gap-[10px] rounded-[11px] border border-[#27272b] bg-[#111114] p-[5px] pl-[14px] focus-within:border-zinc-500">
                <SearchIcon />
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setDraft(e.target.value.toUpperCase())}
                  placeholder="Symbol"
                  aria-label="Symbol"
                  className="min-w-0 flex-1 bg-transparent font-mono text-base font-semibold tabular-nums text-white outline-none placeholder:font-sans placeholder:text-zinc-600"
                />
                <button type="submit" className="whitespace-nowrap rounded-lg bg-[#5BD75B] px-4 py-[9px] text-sm font-bold text-[#04140a] hover:bg-[#4cc44c]">
                  {wallsPending && range === "this_week" ? "Loading..." : "Look Up"}
                </button>
              </div>
            </form>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#5BD75B]">Wall History</div>
            <h1 className="mt-1 text-[22px] font-bold leading-tight tracking-[-0.02em] sm:text-[28px]">
              {!symbol ? (
                "Wall History"
              ) : range === "1m" ? (
                <>
                  <span className="font-mono tabular-nums">{symbol}</span>
                  {" · 4-Week Wall History · "}
                  <span className="font-mono tabular-nums">{dates}</span>
                </>
              ) : (
                <>
                  <span className="font-mono tabular-nums">{symbol}</span>
                  {" Wall Band · "}
                  <span className="font-mono tabular-nums">{dates}</span>
                </>
              )}
            </h1>
            <p className="mt-1.5 max-w-[760px] text-[13px] leading-relaxed text-[#8b8b93]">{copy.blurb}</p>
          </div>
          {range === "this_week" && wallsData?.symbol && (
            <div className="text-right text-[13px] text-[#8b8b93]">
              <b className="font-mono font-semibold tabular-nums text-[#e4e4e7]">{wallsData.symbol}</b>
              {wallsData.asOf && <div className="mt-[2px] font-mono text-[11px] tabular-nums text-[#71717a]">Updated {fmtAsOfET(wallsData.asOf)}</div>}
            </div>
          )}
        </div>

        {range === "this_week" && (
          <>
            {wallsError && <div className="mb-4 rounded-xl border border-[#EF4444]/60 bg-red-950/40 p-4 text-center text-red-300">{wallsError}</div>}
            {!symbol && !wallsError && (
              <div className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-6 py-16 text-center text-[#8b8b93]">
                Enter a symbol and press <b className="text-[#e4e4e7]">Look Up</b> to see its wall history.
              </div>
            )}
            {!!symbol && wallsPending && !wallsError && (
              <div className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-6 py-16 text-center text-[#8b8b93]">
                Loading <span className="font-mono">{symbol}</span>…
              </div>
            )}
            {wallsData && (
              <div>
                {closeWeek?.chart ? (
                  <ThisWeekCard closeWeek={closeWeek} symbol={wallsData.symbol || symbol} />
                ) : (
                  <div className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-6 py-12 text-center text-[#8b8b93]">
                    {history && !history.anchored ? (
                      <>
                        No 7:00 AM baseline for <span className="font-mono">{wallsData.symbol}</span> yet today.
                      </>
                    ) : (
                      <>
                        No week history for <span className="font-mono">{wallsData.symbol || symbol}</span> yet.
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {range !== "this_week" && (
          <>
            {!symbol && (
              <div className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-6 py-16 text-center text-[#8b8b93]">
                Enter a symbol and press <b className="text-[#e4e4e7]">Look Up</b> to see its wall history.
              </div>
            )}
            {histError && <div className="mb-4 rounded-xl border border-[#EF4444]/60 bg-red-950/40 p-4 text-center text-red-300">{histError}</div>}
            {!!symbol && histPending && !histError && (
              <div className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-6 py-16 text-center text-[#8b8b93]">
                Loading {copy.name.toLowerCase()} for <span className="font-mono">{symbol}</span>…
              </div>
            )}
            {histData && histData.symbol === symbol && (range === "last_week" ? <LastWeekPanel view={histData} symbol={symbol} /> : <MonthPanel view={histData} symbol={symbol} />)}
          </>
        )}
      </main>
    </div>
  );
}
