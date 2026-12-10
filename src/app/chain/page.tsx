"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { GateScreen, HelmetLogo, LockIcon, SearchIcon, fmtAsOfET, useGate } from "@/components/shared";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";

const NA = "\u2014";

// ---- formatting ----------------------------------------------------------
const fmtInt = (n: number | null | undefined) => (n === null || n === undefined ? NA : n.toLocaleString("en-US"));
const fmtPx = (n: number | null | undefined) =>
  n === null || n === undefined ? NA : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtIV = (v: number | null | undefined) => (v === null || v === undefined || v <= 0 ? NA : (v * 100).toFixed(1) + "%");
const fmtGex = (v: number | null | undefined) => {
  if (v === null || v === undefined) return NA;
  const m = Math.abs(v) / 1e6;
  if (m < 0.05) return NA;
  return m.toFixed(1) + "M";
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (d: string) => `${MON[parseInt(d.slice(5, 7), 10) - 1]} ${parseInt(d.slice(8, 10), 10)}`;
const longDate = (d: string) => `${shortDate(d)}, ${d.slice(0, 4)}`;
const dteLabel = (e: { dte: number; tag: string }) => e.tag || (e.dte <= 1 ? `${e.dte}DTE` : "");

type Pill = { label: string; tone: "g" | "r" | "p" | "n"; side: "L" | "R" };
const toneCls: Record<Pill["tone"], string> = {
  g: "text-[#5BD75B] bg-[rgba(91,215,91,0.14)]",
  r: "text-[#EF4444] bg-[rgba(239,68,68,0.14)]",
  p: "text-[#c4b5fd] bg-[rgba(167,139,250,0.16)]",
  n: "text-[#e4e4e7] bg-[#26262b]",
};
function PillTag({ p }: { p: Pill }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded px-[6px] py-[1px] text-[10px] font-bold tracking-[0.02em] ${toneCls[p.tone]}`}>
      {p.label}
    </span>
  );
}

// ---- cells ---------------------------------------------------------------
const tdBase = "h-[25px] border-b border-[#16161a] px-[5px] sm:px-3 text-[11.5px] sm:text-[13px] text-[#dcdce0] relative";
function OiCell({ value, max, side }: { value: number; max: number; side: "call" | "put" }) {
  const w = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <td className={`${tdBase} ${side === "call" ? "text-right" : "text-left"}`}>
      <i
        className="absolute top-[5px] bottom-[5px] rounded-[3px]"
        style={
          side === "call"
            ? { right: 0, width: `${w}%`, background: "rgba(91,215,91,0.22)" }
            : { left: 0, width: `${w}%`, background: "rgba(239,68,68,0.22)" }
        }
      />
      <span className="relative">{fmtInt(value)}</span>
    </td>
  );
}

const thBase = "border-b border-[#1f1f23] px-[5px] sm:px-3 py-[6px] text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7d7d86]";

export default function ChainPage() {
  const { unlocked, password, setPassword, error: gateError, unlock, lock } = useGate();
  const [symbol, setSymbol] = useState("SPY");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const startedRef = useRef(false);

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
      const url = `/api/chain?symbol=${encodeURIComponent(s)}&n=11${exp ? `&exp=${encodeURIComponent(exp)}` : ""}`;
      const res = await fetch(url, { cache: "no-store" });
      const json = await res.json();
      if (id !== reqIdRef.current) return;
      if (!res.ok) throw new Error(json.error || "Failed to fetch");
      setData(json);
      setSymbol(json.symbol || s);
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

  // Background refresh of the symbol + expiration currently shown: no loading state / dimming,
  // and on error the last good table stays on screen.
  const shownSymbol: string = data?.symbol || "";
  const shownExp: string = data?.exp || "";
  const refreshChain = useCallback(async () => {
    if (!shownSymbol || inFlightRef.current) return;
    const id = reqIdRef.current;
    inFlightRef.current = true;
    try {
      const url = `/api/chain?symbol=${encodeURIComponent(shownSymbol)}&n=11${shownExp ? `&exp=${encodeURIComponent(shownExp)}` : ""}`;
      const res = await fetch(url, { cache: "no-store" });
      const json = await res.json();
      if (id !== reqIdRef.current || !res.ok || json.error) return;
      setData(json);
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
    startedRef.current = false;
  };

  if (!unlocked) {
    return <GateScreen password={password} setPassword={setPassword} error={gateError} onSubmit={unlock} />;
  }

  // ---- derive table data ------------------------------------------------
  const rows: any[] = data?.rows || [];
  const spot: number = data?.spot ?? 0;
  const w = data?.walls || {};
  const expInfo = (data?.expirations || []).find((e: any) => e.date === data?.exp);
  const st = data?.isNearest ? "ST" : "Exp";

  const pillsAt = (k: number): Pill[] => {
    const out: Pill[] = [];
    if (w.callWall === k) out.push({ label: "Call Wall", tone: "g", side: "L" });
    if (w.shortCallWall === k) out.push({ label: `${st} Call Wall`, tone: "g", side: "L" });
    if (w.maxPain === k) out.push({ label: "Max Pain", tone: "n", side: "L" });
    if (w.putWall === k) out.push({ label: "Put Wall", tone: "r", side: "R" });
    if (w.shortPutWall === k) out.push({ label: `${st} Put Wall`, tone: "r", side: "R" });
    if (w.gammaLevel === k) out.push({ label: "Gamma Level", tone: "p", side: "R" });
    if (w.hvl === k) out.push({ label: "HVL", tone: "p", side: "R" });
    return out;
  };

  const maxOI = rows.reduce((m, r) => Math.max(m, r.call.oi, r.put.oi), 0);
  const lowK = rows.length ? rows[0].strike : 0;
  const highK = rows.length ? rows[rows.length - 1].strike : 0;
  const outside: { label: string; k: number; tone: Pill["tone"] }[] = [];
  const addOut = (label: string, k: number | null, tone: Pill["tone"]) => {
    if (k && (k < lowK || k > highK)) outside.push({ label, k, tone });
  };
  addOut("Call Wall", w.callWall, "g");
  addOut("Put Wall", w.putWall, "r");
  addOut(`${st} Call Wall`, w.shortCallWall, "g");
  addOut(`${st} Put Wall`, w.shortPutWall, "r");
  addOut("Gamma Level", w.gammaLevel, "p");
  addOut("Max Pain", w.maxPain, "n");
  addOut("HVL", w.hvl, "p");

  // rows are ascending; the table shows highest strike first. The spot divider goes where spot crosses.
  const desc = [...rows].reverse();
  const spotAfterIdx = desc.findIndex((r, i) => r.strike > spot && desc[i + 1] && desc[i + 1].strike < spot);

  const hideSm = "hidden sm:table-cell";

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5] [font-variant-numeric:tabular-nums]">
      {/* Header */}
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
          <span className="whitespace-nowrap border-b-2 border-[#5BD75B] py-6 text-[#f4f4f5]">Walls Chain</span>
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

      <main className="mx-auto w-full max-w-[1320px] px-4 pb-8 pt-5 sm:px-6">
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
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="mr-1 hidden text-xs font-semibold uppercase tracking-[0.08em] text-[#8b8b93] sm:inline">Expiration</span>
              <div className="flex min-w-0 gap-2 overflow-x-auto pb-1 lg:pb-0">
                {data.expirations.map((e: any) => {
                  const on = e.date === data.exp;
                  const lab = dteLabel(e);
                  return (
                    <button
                      key={e.date}
                      onClick={() => !on && load(data.symbol, e.date)}
                      disabled={loading}
                      className={`shrink-0 whitespace-nowrap rounded-[9px] border px-[14px] py-2 text-[13px] font-semibold ${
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
                {data.symbol} spot <b className="text-[22px] font-bold tracking-[-0.02em] text-white">{fmtPx(spot)}</b>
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
            <div className="mb-3 flex items-baseline justify-between text-[13px] text-[#8b8b93] lg:hidden">
              <span>
                {data.symbol} spot <b className="ml-1 text-xl font-bold text-white">{fmtPx(spot)}</b>
              </span>
              <span className="text-[11px] text-[#71717a]">
                Updated {fmtAsOfET(data.asOf)}
                {data.source === "unusualwhales" && <span className="ml-1 text-[#F5A524]">&middot; UW backup</span>}
              </span>
            </div>

            <div className={`overflow-hidden rounded-[14px] border border-[#1f1f23] bg-[#101013] transition-opacity ${loading ? "opacity-60" : ""}`}>
              <div className="flex items-center justify-between gap-3 border-b border-[#1f1f23] px-4 py-[14px] sm:px-5">
                <h2 className="text-[15px] font-semibold">
                  {data.symbol} Options Chain &middot; {longDate(data.exp)}
                  {expInfo && dteLabel(expInfo) && <span className="ml-2 font-medium text-[#8b8b93]">&middot; {dteLabel(expInfo)}</span>}
                </h2>
                <span className="hidden text-right text-xs text-[#8b8b93] sm:block">
                  {rows.length} strikes centered on spot &middot; GEX = gamma &times; OI &times; 100 &times; spot
                  <span className="ml-3 hidden text-[#71717a] lg:inline">Updated {fmtAsOfET(data.asOf)}</span>
                  {data.source === "unusualwhales" && <span className="ml-3 text-[#F5A524]">Data: Unusual Whales (backup)</span>}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[360px] table-fixed border-collapse sm:min-w-[1100px]">
                  <colgroup>
                    <col className="sm:w-[5.9%]" />
                    <col className="sm:w-[5.9%]" />
                    <col className="hidden sm:table-column sm:w-[5.9%]" />
                    <col className="hidden sm:table-column sm:w-[5.9%]" />
                    <col className="hidden sm:table-column sm:w-[5.9%]" />
                    <col className="sm:w-[5.9%]" />
                    <col className="w-[84px] sm:w-[29.2%]" />
                    <col className="sm:w-[5.9%]" />
                    <col className="hidden sm:table-column sm:w-[5.9%]" />
                    <col className="hidden sm:table-column sm:w-[5.9%]" />
                    <col className="hidden sm:table-column sm:w-[5.9%]" />
                    <col className="sm:w-[5.9%]" />
                    <col className="sm:w-[5.9%]" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th colSpan={3} className="border-b border-[#1f1f23] bg-[rgba(91,215,91,0.04)] py-[7px] text-center text-xs font-semibold tracking-[0.16em] text-[#5BD75B] sm:hidden">
                        CALLS
                      </th>
                      <th colSpan={6} className="hidden border-b border-[#1f1f23] bg-[rgba(91,215,91,0.04)] py-[7px] text-center text-xs font-semibold tracking-[0.16em] text-[#5BD75B] sm:table-cell">
                        CALLS
                      </th>
                      <th className="border-b border-x border-[#1f1f23] bg-[#0d0d10]" />
                      <th colSpan={3} className="border-b border-[#1f1f23] bg-[rgba(239,68,68,0.04)] py-[7px] text-center text-xs font-semibold tracking-[0.16em] text-[#EF4444] sm:hidden">
                        PUTS
                      </th>
                      <th colSpan={6} className="hidden border-b border-[#1f1f23] bg-[rgba(239,68,68,0.04)] py-[7px] text-center text-xs font-semibold tracking-[0.16em] text-[#EF4444] sm:table-cell">
                        PUTS
                      </th>
                    </tr>
                    <tr>
                      <th className={`${thBase} text-left`}>GEX</th>
                      <th className={`${thBase} text-right`}>IV</th>
                      <th className={`${thBase} text-right ${hideSm}`}>Bid</th>
                      <th className={`${thBase} text-right ${hideSm}`}>Ask</th>
                      <th className={`${thBase} text-right ${hideSm}`}>Volume</th>
                      <th className={`${thBase} text-right`}>OI</th>
                      <th className={`${thBase} text-center`}>Strike</th>
                      <th className={`${thBase} text-left`}>OI</th>
                      <th className={`${thBase} text-left ${hideSm}`}>Volume</th>
                      <th className={`${thBase} text-left ${hideSm}`}>Bid</th>
                      <th className={`${thBase} text-left ${hideSm}`}>Ask</th>
                      <th className={`${thBase} text-right`}>IV</th>
                      <th className={`${thBase} text-right`}>GEX</th>
                    </tr>
                  </thead>
                  <tbody>
                    {desc.map((r, i) => {
                      const pills = pillsAt(r.strike);
                      const L = pills.filter((p) => p.side === "L");
                      const R = pills.filter((p) => p.side === "R");
                      return (
                        <FragmentRow key={r.strike} divider={i === spotAfterIdx ? fmtPx(spot) : null}>
                          <tr className={pills.length ? "bg-white/[0.02]" : ""}>
                            <td className={`${tdBase} text-left`}>{fmtGex(r.call.gex)}</td>
                            <td className={`${tdBase} text-right`}>{fmtIV(r.call.iv)}</td>
                            <td className={`${tdBase} text-right ${hideSm}`}>{fmtPx(r.call.bid)}</td>
                            <td className={`${tdBase} text-right ${hideSm}`}>{fmtPx(r.call.ask)}</td>
                            <td className={`${tdBase} text-right ${hideSm}`}>{fmtInt(r.call.volume)}</td>
                            <OiCell value={r.call.oi} max={maxOI} side="call" />
                            <td className="h-[25px] border-x border-b border-[#1f1f23] border-b-[#16161a] bg-[#0d0d10] px-1 text-center">
                              <div className="flex flex-col items-center justify-center sm:grid sm:grid-cols-[1fr_52px_1fr] sm:gap-1">
                                <div className="hidden justify-end gap-1 sm:flex">
                                  {L.map((p) => <PillTag key={p.label} p={p} />)}
                                </div>
                                <span className="text-sm font-bold text-white">{r.strike}</span>
                                <div className="hidden justify-start gap-1 sm:flex">
                                  {R.map((p) => <PillTag key={p.label} p={p} />)}
                                </div>
                                {pills.length > 0 && (
                                  <div className="mb-[2px] flex flex-wrap justify-center gap-[3px] sm:hidden">
                                    {pills.map((p) => <PillTag key={p.label} p={p} />)}
                                  </div>
                                )}
                              </div>
                            </td>
                            <OiCell value={r.put.oi} max={maxOI} side="put" />
                            <td className={`${tdBase} text-left ${hideSm}`}>{fmtInt(r.put.volume)}</td>
                            <td className={`${tdBase} text-left ${hideSm}`}>{fmtPx(r.put.bid)}</td>
                            <td className={`${tdBase} text-left ${hideSm}`}>{fmtPx(r.put.ask)}</td>
                            <td className={`${tdBase} text-right`}>{fmtIV(r.put.iv)}</td>
                            <td className={`${tdBase} text-right`}>{fmtGex(r.put.gex)}</td>
                          </tr>
                        </FragmentRow>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Legend */}
            <div className="mt-3 flex flex-wrap items-center gap-[10px] text-xs text-[#a1a1aa]">
              {outside.length > 0 && (
                <>
                  <span>Walls outside this window:</span>
                  {outside.map((o) => (
                    <span key={o.label} className={`inline-block rounded px-[6px] py-[1px] text-[10px] font-bold ${toneCls[o.tone]}`}>
                      {o.label} {o.k}
                    </span>
                  ))}
                </>
              )}
              <span className="sm:ml-auto">Bars behind OI = share of largest OI shown &middot; {NA} = no data from Polygon</span>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

// Optionally renders the spot divider row above its child row.
function FragmentRow({ divider, children }: { divider: string | null; children: React.ReactNode }) {
  return (
    <>
      {children}
      {divider !== null && (
        <>
          <tr aria-label="spot" className="sm:hidden">
            <SpotCell colSpan={7} label={divider} />
          </tr>
          <tr aria-label="spot" className="hidden sm:table-row">
            <SpotCell colSpan={13} label={divider} />
          </tr>
        </>
      )}
    </>
  );
}

function SpotCell({ colSpan, label }: { colSpan: number; label: string }) {
  return (
    <td colSpan={colSpan} className="relative h-[22px] p-0">
      <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-white/60" />
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="relative rounded-[5px] bg-white px-[9px] py-[2px] text-[11px] font-bold text-[#09090b]">SPOT {label}</span>
      </div>
    </td>
  );
}
