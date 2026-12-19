"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { GateScreen, HelmetLogo, LockIcon, SearchIcon, fmtAsOfET, useGate } from "@/components/shared";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import {
  fmtETShort,
  fmtStrike,
  logRows,
  netGexLogRows,
  netGexMovedInfo,
  movedInfo,
  loadLastSymbol,
  loadTodayHistory,
  readAnyHistory,
  recordReading,
  saveLastSymbol,
  saveServerHistory,
  wallsFromPayload,
  SHORT_DATED,
  NET_GEX_DEFS,
  type LevelKey,
  type NetGexKey,
  type WallHistory,
  type WallKey,
} from "@/lib/wallHistory";

import type { CloseWeek } from "@/lib/closeWeek";

const NA = "\u2014";
const MINUS = "\u2212";

const isMissing = (v: unknown) => v === undefined || v === null || v === "N/A" || v === "";
const num = (v: unknown): number | null => {
  if (isMissing(v)) return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[$,\u00B1]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const show = (v: unknown) => (isMissing(v) ? NA : String(v));
const fmt2 = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtP = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const moveMoney = (v: unknown) => {
  const n = num(v);
  return n === null ? NA : "\u00B1$" + n.toFixed(2);
};
const signed = (n: number, digits = 2) => (n > 0 ? "+" : n < 0 ? MINUS : "") + Math.abs(n).toFixed(digits);

function pctFromSpot(strike: unknown, spot: unknown) {
  const k = num(strike);
  const s = num(spot);
  if (k === null || s === null || s === 0) return NA;
  return signed(((k - s) / s) * 100) + "%";
}
function dowOf(dateStr: string) {
  return new Date(dateStr + "T00:00:00Z").getUTCDay();
}
function weekdayShort(dateStr: string) {
  return new Date(dateStr + "T00:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}
// "2026-12-10" -> "12/10"
function mmdd(dateStr: unknown) {
  if (isMissing(dateStr) || typeof dateStr !== "string") return NA;
  const d = new Date(dateStr + "T12:00:00Z");
  if (isNaN(d.getTime())) return NA;
  return String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + String(d.getUTCDate()).padStart(2, "0");
}
// Week-range logic: Monday of the week containing weeklyExp -> weeklyExp
function weekRangeLabel(e: unknown) {
  if (isMissing(e) || typeof e !== "string") return "Week of " + NA;
  const d = new Date(e + "T12:00:00Z");
  if (isNaN(d.getTime())) return "Week of " + NA;
  const m = new Date(d);
  m.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const f = (x: Date) => String(x.getUTCMonth() + 1).padStart(2, "0") + "/" + String(x.getUTCDate()).padStart(2, "0");
  return "Week of " + f(m) + " to " + f(d);
}

/* ---------------- Range bar ---------------- */

type BarLabel = {
  key: string;
  price: number;
  name: string;
  color: string;
  row: "top" | "bottom";
  kind: "tick" | "spot";
  clamp: "left" | "right" | null;
  x: number; // tick position, % of bar
  lx: number; // label position, % of bar
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// Push labels apart horizontally so neighbours keep at least `gap` % between them.
function spread(items: BarLabel[], gap: number) {
  const s = [...items].sort((a, b) => a.x - b.x);
  for (const it of s) it.lx = it.x;
  for (let pass = 0; pass < 8; pass++) {
    for (let i = 1; i < s.length; i++) {
      const need = gap - (s[i].lx - s[i - 1].lx);
      if (need > 0) {
        s[i - 1].lx -= need / 2;
        s[i].lx += need / 2;
      }
    }
    for (const it of s) it.lx = clamp(it.lx, 4, 96);
  }
}

function RangeBar({
  width,
  spot,
  daily,
  weekly,
  putWall,
  callWall,
}: {
  width: number;
  spot: number | null;
  daily: number | null;
  weekly: number | null;
  putWall: number | null;
  callWall: number | null;
}) {
  if (spot === null) {
    return <div className="mt-6 text-sm text-[#8b8b93]">Range bar unavailable (no spot price).</div>;
  }

  // Scale = weekly expected-move range around spot (fallback: daily, then +/-5%)
  const half = weekly ?? daily ?? spot * 0.05;
  const wLo = spot - half;
  const wHi = spot + half;
  const pad = half * 0.1;
  const a = wLo - pad;
  const b = wHi + pad;
  const X = (p: number) => ((p - a) / (b - a)) * 100;

  const labels: BarLabel[] = [];
  const add = (key: string, price: number | null, name: string, color: string, row: "top" | "bottom", kind: "tick" | "spot" = "tick") => {
    if (price === null) return;
    let c: "left" | "right" | null = null;
    let x = X(price);
    if (price < wLo) {
      c = "left";
      x = 1.5;
    } else if (price > wHi) {
      c = "right";
      x = 98.5;
    }
    labels.push({ key, price, name, color, row, kind, clamp: c, x, lx: x });
  };

  add("wl", wLo, "Weekly low", "#8fbf8f", "top");
  add("wh", wHi, "Weekly high", "#8fbf8f", "top");
  add("spot", spot, "Spot", "#ffffff", "top", "spot");
  if (daily !== null) {
    add("dl", spot - daily, "Daily low", "#8fbf8f", "bottom");
    add("dh", spot + daily, "Daily high", "#8fbf8f", "bottom");
  }
  add("pw", putWall, "Put Wall", "#EF4444", "bottom");
  add("cw", callWall, "Call Wall", "#5BD75B", "bottom");

  // Minimum label spacing in % of bar width, based on measured width (px -> %)
  const w = Math.max(width, 280);
  const pctOf = (px: number) => (px / w) * 100;
  spread(labels.filter((l) => l.row === "top" && l.kind !== "spot"), pctOf(92));
  spread(labels.filter((l) => l.row === "bottom"), pctOf(84));
  // Spot pill shares the top row: nudge it away from weekly-low/high labels if close
  const spotL = labels.find((l) => l.kind === "spot");
  if (spotL) {
    spotL.lx = spotL.x;
    for (let pass = 0; pass < 4; pass++) {
      for (const o of labels) {
        if (o.row !== "top" || o.kind === "spot") continue;
        const need = pctOf(118) - Math.abs(spotL.lx - o.lx);
        if (need > 0) spotL.lx += (spotL.lx >= o.lx ? 1 : -1) * need;
      }
    }
    spotL.lx = clamp(spotL.lx, 6, 94);
  }

  const segL = X(wLo);
  const segW = X(wHi) - X(wLo);
  const dL = daily !== null ? X(spot - daily) : 0;
  const dW = daily !== null ? X(spot + daily) - X(spot - daily) : 0;

  return (
    <div>
      <div className="relative mt-5 h-[118px] sm:h-[124px]">
        {/* track */}
        <div className="absolute left-0 right-0 top-[50px] h-3 rounded-md bg-[#1a1a1e]" />
        {/* weekly band */}
        <div className="absolute top-[50px] h-3 rounded-md bg-[rgba(91,215,91,0.16)]" style={{ left: `${segL}%`, width: `${segW}%` }} />
        {/* daily band */}
        {daily !== null && (
          <div className="absolute top-[50px] h-3 bg-[rgba(91,215,91,0.38)]" style={{ left: `${dL}%`, width: `${dW}%` }} />
        )}

        {labels.map((l) => {
          const arrow = l.clamp === "left" ? "\u25C0 " : l.clamp === "right" ? "" : "";
          const arrowR = l.clamp === "right" ? " \u25B6" : "";
          if (l.kind === "spot") {
            return (
              <div key={l.key}>
                <i className="absolute top-[32px] h-12 w-1 -translate-x-1/2 rounded-sm bg-white shadow-[0_0_0_3px_#101013]" style={{ left: `${l.x}%` }} />
                <div
                  className="absolute top-0 -translate-x-1/2 whitespace-nowrap rounded-md bg-white px-2.5 py-1 font-mono text-[12.5px] font-bold tabular-nums text-[#09090b]"
                  style={{ left: `${l.lx}%` }}
                >
                  Spot {fmtP(l.price)}
                </div>
              </div>
            );
          }
          const top = l.row === "top";
          return (
            <div key={l.key}>
              <i
                className="absolute top-[38px] h-9 w-[2px] -translate-x-1/2 rounded-sm"
                style={{ left: `${l.x}%`, background: l.color }}
              />
              <div
                className={`absolute -translate-x-1/2 whitespace-nowrap text-center text-[11px] sm:text-xs leading-tight text-[#a1a1aa] ${top ? "top-[2px]" : "top-[80px]"}`}
                style={{ left: `${l.lx}%` }}
              >
                {arrow}
                {l.name}
                {arrowR}
                <b className="block font-mono text-[15px] font-bold tabular-nums tracking-[-0.01em] sm:text-[17px]" style={{ color: l.color }}>
                  {fmtP(l.price)}
                </b>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-xs text-[#a1a1aa]">
        <span>
          <i className="mr-[7px] inline-block h-2 w-[18px] rounded-sm bg-[rgba(91,215,91,0.38)] align-middle" />
          Daily expected move <span className="font-mono tabular-nums">{moveMoney(daily)}</span>
        </span>
        <span>
          <i className="mr-[7px] inline-block h-2 w-[18px] rounded-sm bg-[rgba(91,215,91,0.16)] align-middle" />
          Weekly expected move <span className="font-mono tabular-nums">{moveMoney(weekly)}</span>
        </span>
      </div>
    </div>
  );
}

function WallChangesLog({ history, symbol }: { history: WallHistory | null; symbol: string }) {
  const rows = logRows(history);
  const openTimes = history ? Object.values(history.openAt).filter(Boolean).sort() : [];
  const firstAt = openTimes[0] ? fmtETShort(openTimes[0] as string) : "";
  return (
    <section className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013]">
      <div className="flex items-center justify-between gap-3 border-b border-[#1f1f23] px-5 sm:px-[22px] py-[12px]">
        <div className="flex items-center gap-[10px] text-xs font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">
          <i className="h-[14px] w-[3px] rounded-sm bg-[#F5A524]" />
          Wall Changes Today
        </div>
        {firstAt && <span className="font-mono text-[11px] tabular-nums text-[#71717a]">First reading {firstAt} ET</span>}
      </div>
      {rows.length === 0 ? (
        <div className="px-5 sm:px-[22px] py-3 text-[13px] text-[#8b8b93]">No wall changes for <span className="font-mono">{symbol}</span> yet today.</div>
      ) : (
        <ul className="max-h-[440px] flex-1 divide-y divide-[#1a1a1e] overflow-y-auto">
          {rows.map((r, i) => (
            <li key={`${r.key}-${r.at}-${i}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-5 sm:px-[22px] py-[9px] text-[13px]">
              <span className="w-[6.5rem] whitespace-nowrap font-mono tabular-nums text-[#8b8b93]">{fmtETShort(r.at)} ET</span>
              <span className="font-semibold text-[#e4e4e7]">
                {r.label}
                {r.rolled && <span className="ml-2 text-[11px] font-normal text-[#71717a]">expiration rolled</span>}
              </span>
              <span className="whitespace-nowrap font-mono tabular-nums">
                <span className="text-[#8b8b93]">{fmtStrike(r.from)}</span>
                <span className="mx-2 text-[#71717a]">&rarr;</span>
                <b className="font-bold text-white">{fmtStrike(r.to)}</b>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MovedTag({ history, wallKey }: { history: WallHistory | null; wallKey: WallKey }) {
  const m = movedInfo(history, wallKey);
  if (!m) return null;
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-md border border-[#F5A524]/40 bg-[#F5A524]/10 px-[7px] py-[1px] font-mono text-[11px] font-medium tabular-nums text-[#F5A524]"
      title={`First reading today at ${fmtETShort(m.openAt)} ET`}
    >
      was {fmtStrike(m.open)} at open &middot; moved {fmtETShort(m.movedAt)} ET
    </span>
  );
}

function fmtGexMoney(v: unknown) {
  const n = num(v);
  if (n === null) return NA;
  const a = Math.abs(n);
  const sign = n > 0 ? "+" : n < 0 ? MINUS : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(0)}K`;
  return `${sign}$${a.toFixed(0)}`;
}

function NetGexMovedTag({ history, levelKey }: { history: WallHistory | null; levelKey: NetGexKey }) {
  const m = netGexMovedInfo(history, levelKey);
  if (!m) return null;
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-md border border-[#F5A524]/40 bg-[#F5A524]/10 px-[7px] py-[1px] font-mono text-[11px] font-medium tabular-nums text-[#F5A524]"
      title={`First reading today at ${fmtETShort(m.openAt)} ET`}
    >
      was {fmtStrike(m.open)} at open &middot; moved {fmtETShort(m.movedAt)} ET
    </span>
  );
}

function RegimeLine({ total, scope }: { total: unknown; scope: string }) {
  const n = num(total);
  const pos = n !== null && n > 0;
  const neg = n !== null && n < 0;
  const cls = pos ? "text-[#5BD75B]" : neg ? "text-[#EF4444]" : "text-[#8b8b93]";
  return (
    <div className="border-t border-[#1a1a1e] px-5 sm:px-[22px] py-[10px] text-[12.5px]">
      <span className={`font-semibold ${cls}`}>
        {n === null ? (
          <>
            Gamma regime <span className="font-mono tabular-nums">{NA}</span>
          </>
        ) : (
          <>
            {pos ? "Positive" : neg ? "Negative" : "Neutral"} gamma, total <span className="font-mono tabular-nums">{fmtGexMoney(n)}</span>
          </>
        )}
      </span>
      <span className="ml-2 text-[#71717a]">{scope}</span>
    </div>
  );
}

function NetGexChangesLog({ history, symbol }: { history: WallHistory | null; symbol: string }) {
  const rows = netGexLogRows(history);
  const ng = history?.netGex;
  const openTimes = ng ? Object.values(ng.openAt).filter(Boolean).sort() : [];
  const firstAt = openTimes[0] ? fmtETShort(openTimes[0] as string) : "";
  return (
    <section className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013]">
      <div className="flex items-center justify-between gap-3 border-b border-[#1f1f23] px-5 sm:px-[22px] py-[12px]">
        <div className="flex items-center gap-[10px] text-xs font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">
          <i className="h-[14px] w-[3px] rounded-sm bg-[#22d3ee]" />
          Net GEX Changes Today
        </div>
        {firstAt && <span className="font-mono text-[11px] tabular-nums text-[#71717a]">First reading {firstAt} ET</span>}
      </div>
      {rows.length === 0 ? (
        <div className="px-5 sm:px-[22px] py-3 text-[13px] text-[#8b8b93]">No Net GEX changes for <span className="font-mono">{symbol}</span> yet today.</div>
      ) : (
        <ul className="max-h-[440px] flex-1 divide-y divide-[#1a1a1e] overflow-y-auto">
          {rows.map((r, i) => (
            <li key={`${r.key}-${r.at}-${i}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-5 sm:px-[22px] py-[9px] text-[13px]">
              <span className="w-[6.5rem] whitespace-nowrap font-mono tabular-nums text-[#8b8b93]">{fmtETShort(r.at)} ET</span>
              <span className="font-semibold text-[#e4e4e7]">
                {r.label}
                {r.rolled && <span className="ml-2 text-[11px] font-normal text-[#71717a]">expiration rolled</span>}
              </span>
              <span className="whitespace-nowrap font-mono tabular-nums">
                <span className="text-[#8b8b93]">{fmtStrike(r.from)}</span>
                <span className="mx-2 text-[#71717a]">&rarr;</span>
                <b className="font-bold text-white">{fmtStrike(r.to)}</b>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------- Move from the close / This Week ---------------- */

const UP = "#5BD75B";
const DOWN = "#EF4444";
const trimNum = (n: number) => Number(n.toFixed(2));
// +5 / −3.5 / 0
const signedLevel = (n: number) => (n > 0 ? "+" : n < 0 ? MINUS : "") + fmtStrike(Math.abs(trimNum(n)));
const deltaColor = (n: number) => (n > 0 ? UP : n < 0 ? DOWN : "#8b8b93");

// Small tag next to each level: baseline, previous session's close, and the move between them.
function CloseTag({ history, closeWeek, levelKey }: { history: WallHistory | null; closeWeek?: CloseWeek | null; levelKey: LevelKey }) {
  const c = closeWeek?.close?.levels?.[levelKey];
  const isNet = NET_GEX_DEFS.some((d) => d.key === levelKey);
  const open = isNet ? history?.netGex?.open?.[levelKey as NetGexKey] : history?.open?.[levelKey as WallKey];
  if (!c || open === undefined || !history?.anchored || closeWeek?.date !== history.date) return null;
  const d = open - c.v;
  const openExp = isNet ? history.netGex?.openExp?.[levelKey as NetGexKey] : history.openExp?.[levelKey as WallKey];
  const rolled = SHORT_DATED.includes(levelKey) && (!c.exp || !openExp || c.exp !== openExp);
  const openAt = (isNet ? history.netGex?.openAt?.[levelKey as NetGexKey] : history.openAt?.[levelKey as WallKey]) || "";
  return (
    <span
      className="inline-flex items-center gap-[5px] whitespace-nowrap rounded-md border border-[#2a2a30] bg-[#16161a] px-[7px] py-[1px] font-mono text-[11px] font-medium tabular-nums text-[#a1a1aa]"
      title={`Baseline ${fmtStrike(open)}${openAt ? ` (first reading ${fmtETShort(openAt)} ET)` : ""}; close ${fmtStrike(c.v)} on ${mmdd(closeWeek?.close?.date)} (4:00 PM ET value)${rolled ? "; the expiration rolled overnight, so these are different expirations" : ""}`}
    >
      <span>open <b className="font-semibold text-[#e4e4e7]">{fmtStrike(open)}</b></span>
      <span className="text-[#52525b]">&middot;</span>
      <span>close {fmtStrike(c.v)}</span>
      <span className="font-semibold" style={{ color: deltaColor(d) }}>
        ({d === 0 ? "0" : signedLevel(d)})
      </span>
      {rolled && <span className="text-[#71717a]">&#8635;</span>}
    </span>
  );
}

// Compact "This week" line on the home page; the full band chart lives on /week.
function WeekSummaryLine({ closeWeek, symbol }: { closeWeek?: CloseWeek | null; symbol: string }) {
  const c = closeWeek?.chart;
  if (!c) return null;
  const call = c.levels.callWall;
  const put = c.levels.putWall;
  const last = (pts: [string, number, number][]) => pts[pts.length - 1][2];
  const w0 = call && put ? call.start - put.start : null;
  const w1 = call && put ? last(call.pts) - last(put.pts) : null;
  const majors = (["callWall", "putWall", "gammaFlip", "netGexPos", "netGexNeg"] as const)
    .filter((k) => k === "callWall" || k === "putWall" || k === "gammaFlip")
    .reduce((n, k) => n + (c.levels[k]?.moves.filter((m) => m.major).length || 0), 0);
  const trimN = (n: number) => fmtStrike(Number(n.toFixed(2)));
  return (
    <Link
      href={`/week?symbol=${encodeURIComponent(symbol)}`}
      className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-[#1f1f23] bg-[#101013] px-5 sm:px-[22px] py-[12px] text-[13px] hover:border-[#a78bfa]/60 lg:mt-5"
    >
      <span className="flex items-center gap-[10px] text-xs font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">
        <i className="h-[14px] w-[3px] rounded-sm bg-[#a78bfa]" />
        This week:
      </span>
      {w0 !== null && w1 !== null && (
        <span className="text-[#a1a1aa]">
          band <b className="font-mono font-semibold tabular-nums text-[#f4f4f5]">{trimN(w0)}</b>
          <span className="mx-1 text-[#71717a]">&rarr;</span>
          <b className="font-mono font-semibold tabular-nums text-[#f4f4f5]">{trimN(w1)}</b>
        </span>
      )}
      <span className="text-[#52525b]">&middot;</span>
      <span className="text-[#a1a1aa]">
        <b className="font-mono font-semibold tabular-nums text-[#f4f4f5]">{majors}</b> major {majors === 1 ? "move" : "moves"}
      </span>
      <span className="ml-auto whitespace-nowrap font-semibold text-[#a78bfa]">View chart &rarr;</span>
    </Link>
  );
}

/* ---------------- Tiles / columns ---------------- */

function Tile({
  name,
  value,
  valueClass = "text-white",
  meta,
  pct,
  pctClass = "text-[#a1a1aa]",
  tag,
  note,
}: {
  name: string;
  value: string;
  valueClass?: string;
  meta: React.ReactNode;
  pct: string;
  pctClass?: string;
  tag?: React.ReactNode;
  note?: string;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-3 border-b border-[#1a1a1e] px-5 sm:px-[22px] py-[13px] last:border-b-0">
      <div className="min-w-0">
        <div className="text-[15px] font-semibold text-[#e4e4e7]">{name}</div>
        <div className="mt-[5px] flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[#8b8b93]">
          {meta}
          {tag}
        </div>
      </div>
      <div>
        <div className={`text-right font-mono text-[32px] font-bold tabular-nums leading-none tracking-[-0.03em] sm:text-[36px] ${valueClass}`}>{value}</div>
        <div className={`mt-1.5 text-right font-mono text-[13px] font-semibold tabular-nums ${pctClass}`}>{pct}</div>
        {note && <div className="mt-0.5 text-right text-[11.5px] text-[#71717a]">{note}</div>}
      </div>
    </div>
  );
}

function Column({ title, color, children }: { title: string; color: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013]">
      <div
        className="flex items-center gap-[10px] border-b border-[#1f1f23] px-5 sm:px-[22px] py-[15px] text-xs font-bold uppercase tracking-[0.16em]"
        style={{ color }}
      >
        <i className="h-[14px] w-[3px] rounded-sm" style={{ background: color }} />
        {title}
      </div>
      {children}
    </section>
  );
}

export default function Home() {
  const { unlocked, password, setPassword, error: gateError, unlock, lock } = useGate();
  const [symbol, setSymbol] = useState("SPY");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [barW, setBarW] = useState(1100);
  const barRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState("");

  const handleLock = () => {
    lock();
    setData(null);
    setHistory(null);
  };

  const [history, setHistory] = useState<WallHistory | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recordWalls = (json: any) => {
    const sym = String(json?.symbol || "").trim().toUpperCase();
    // Shared server copy (Redis) when the API sent one; otherwise this browser's own localStorage history.
    if (json?.history && json.historySource === "server") {
      const serverH = saveServerHistory(sym, json.history as WallHistory);
      if (serverH) {
        setHistory(serverH);
        return;
      }
    }
    const { values, exp } = wallsFromPayload(json);
    const spotN = parseFloat(String(json?.spot ?? ""));
    setHistory(recordReading(sym, String(json?.asOf || ""), values, exp, undefined, Number.isFinite(spotN) && spotN > 0 ? spotN : undefined));
  };

  // One request at a time. Each new search gets a new id so a slow older response can't overwrite it.
  const reqIdRef = useRef(0);
  const inFlightRef = useRef(false);

  const fetchWalls = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const sym = symbol.trim().toUpperCase();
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
      recordWalls(json);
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
  };

  // Background refresh for the symbol currently shown: no loading state, and on error the
  // last good data stays on screen.
  const loadedSymbol: string = data?.symbol || "";
  const refreshWalls = useCallback(async () => {
    if (!loadedSymbol || inFlightRef.current) return;
    const id = reqIdRef.current;
    inFlightRef.current = true;
    try {
      const res = await fetch(`/api/walls?symbol=${encodeURIComponent(loadedSymbol)}`, { cache: "no-store" });
      const json = await res.json();
      if (id !== reqIdRef.current || !res.ok || json.error) return;
      setData(json);
      recordWalls(json);
    } catch {
      // keep showing the last good data
    } finally {
      if (id === reqIdRef.current) inFlightRef.current = false;
    }
  }, [loadedSymbol]);

  useAutoRefresh(!!loadedSymbol, refreshWalls);

  // Another tab recorded a change for this ticker: show it here too.
  useEffect(() => {
    if (!loadedSymbol) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key.startsWith(`arete-wall-history:${loadedSymbol}`)) {
        setHistory(loadTodayHistory(loadedSymbol) ?? readAnyHistory(loadedSymbol));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [loadedSymbol]);

  // After a reload / return visit: reload the last ticker automatically (no need to press
  // Look Up again). Its stored anchor + log come back from localStorage with the response.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (!unlocked || restoredRef.current) return;
    restoredRef.current = true;
    const last = loadLastSymbol();
    if (!last) return;
    const id = ++reqIdRef.current;
    inFlightRef.current = true;
    (async () => {
      try {
        const res = await fetch(`/api/walls?symbol=${encodeURIComponent(last)}`, { cache: "no-store" });
        const json = await res.json();
        if (id !== reqIdRef.current || !res.ok || json.error) return;
        setData(json);
        recordWalls(json);
      } catch {
        // keep whatever is on screen
      } finally {
        if (id === reqIdRef.current) inFlightRef.current = false;
      }
    })();
  }, [unlocked]);

  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBarW(el.clientWidth || 1100));
    ro.observe(el);
    setBarW(el.clientWidth || 1100);
    return () => ro.disconnect();
  }, [data]);

  if (!unlocked) {
    return <GateScreen password={password} setPassword={setPassword} error={gateError} onSubmit={unlock} />;
  }

  const spotN = num(data?.spot);
  const prevN = num(data?.prevClose);
  const callN = num(data?.callWall);
  const putN = num(data?.putWall);
  const dailyN = num(data?.dailyMove);
  const weeklyN = num(data?.weeklyMove);

  // Regime from total call/put walls vs spot
  let regime = NA;
  let regimeNote: React.ReactNode = "";
  let regimeCls = "border-zinc-600 text-zinc-300 bg-transparent";
  if (spotN !== null && callN !== null && spotN >= callN) {
    regime = "Above call wall";
    regimeNote = (
      <>
        Spot is at or above Call Wall <span className="font-mono tabular-nums">{show(data.callWall)}</span>
      </>
    );
    regimeCls = "border-[rgba(91,215,91,0.45)] text-[#5BD75B] bg-[rgba(91,215,91,0.08)]";
  } else if (spotN !== null && putN !== null && spotN <= putN) {
    regime = "Below put wall";
    regimeNote = (
      <>
        Spot is at or below Put Wall <span className="font-mono tabular-nums">{show(data.putWall)}</span>
      </>
    );
    regimeCls = "border-[rgba(239,68,68,0.45)] text-[#EF4444] bg-[rgba(239,68,68,0.08)]";
  } else if (spotN !== null && callN !== null && putN !== null && putN < spotN && spotN < callN) {
    regime = `Inside range \u00B7 ${show(data.putWall)} \u2013 ${show(data.callWall)}`;
    regimeNote = "Between Put Wall and Call Wall";
    regimeCls = "border-[rgba(91,215,91,0.45)] text-[#5BD75B] bg-[rgba(91,215,91,0.08)]";
  }

  // Change vs previous close
  let changeText = NA;
  let changeCls = "text-[#a1a1aa]";
  if (spotN !== null && prevN !== null && prevN !== 0) {
    const d = spotN - prevN;
    changeText = `${signed(d)} (${signed((d / prevN) * 100)}%)`;
    changeCls = d > 0 ? "text-[#5BD75B]" : d < 0 ? "text-[#EF4444]" : "text-[#a1a1aa]";
  }

  const rangeText = (move: number | null) =>
    spotN === null || move === null ? NA : `${fmt2(spotN - move)} \u2013 ${fmt2(spotN + move)}`;

  const shortExp = mmdd(data?.shortestExp);
  const mondayIsMonday = data?.mondayDate && data.mondayDate !== "N/A" && dowOf(data.mondayDate) === 1;
  const monOpenLabel =
    data?.mondayDate && data.mondayDate !== "N/A" && !mondayIsMonday
      ? `${weekdayShort(data.mondayDate)} (${mmdd(data.mondayDate)}) Open`
      : "Mon Open";
  const monOpenDated =
    monOpenLabel + (data?.mondayDate && data.mondayDate !== "N/A" && mondayIsMonday ? ` (${mmdd(data.mondayDate)})` : "");
  const monOpenValue = isMissing(data?.mondayOpen) ? NA : "$" + data.mondayOpen;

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
        <nav className="flex min-w-0 justify-center gap-2 overflow-x-auto text-[12px] font-medium [-ms-overflow-style:none] [scrollbar-width:none] sm:gap-7 sm:text-sm [&::-webkit-scrollbar]:hidden">
          <Link href="/chain" className="shrink-0 whitespace-nowrap text-[#d4d4d8] hover:text-[#5BD75B]">
            Walls Chain
          </Link>
          <Link href={`/week${data?.symbol ? `?symbol=${encodeURIComponent(data.symbol)}` : ""}`} className="shrink-0 whitespace-nowrap text-[#d4d4d8] hover:text-[#5BD75B]">
            Wall History
          </Link>
        </nav>
        <div className="flex justify-end">
          <button
            onClick={handleLock}
            className="flex items-center gap-[7px] rounded-[9px] border border-[#2e2e33] px-2.5 py-[7px] text-[13px] font-medium text-[#e4e4e7] hover:border-zinc-400 sm:px-3"
          >
            <LockIcon className="w-[13px] h-[13px]" />
            <span className="hidden sm:inline">Lock</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1240px] px-4 sm:px-6 pt-5 pb-8">
        {/* Search */}
        <div className="mb-4 flex items-center justify-between gap-4">
          <form onSubmit={fetchWalls} className="w-full sm:w-[380px]">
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
            <div className="hidden sm:block text-right text-[13px] text-[#8b8b93]">
              Walls / <b className="font-mono font-semibold tabular-nums text-[#e4e4e7]">{data.symbol}</b>
              {data.asOf && <div className="mt-[2px] font-mono text-[11px] tabular-nums text-[#71717a]">Updated {fmtAsOfET(data.asOf)}</div>}
              {data.source === "unusualwhales" && <div className="mt-[2px] text-[11px] text-[#F5A524]">Data: Unusual Whales (backup)</div>}
            </div>
          )}
        </div>

        {data?.asOf && (
          <div className="sm:hidden -mt-2 mb-3 font-mono text-[11px] tabular-nums text-[#71717a]">
            Updated {fmtAsOfET(data.asOf)}
            {data.source === "unusualwhales" && <span className="ml-2 text-[#F5A524]">&middot; Data: Unusual Whales (backup)</span>}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-xl border border-[#EF4444]/60 bg-red-950/40 p-4 text-center text-red-300">{error}</div>
        )}

        {data && (
          <>
            {/* Hero */}
            <div className="mb-4 rounded-2xl border border-[#1f1f23] bg-[#101013] px-5 sm:px-8 pt-5 pb-4">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-[auto_1px_1fr] md:gap-8 md:items-center">
                <div>
                  <div className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#8b8b93]">
                    <span className="font-mono normal-case tracking-normal">{data.symbol}</span> &middot; Spot
                  </div>
                  <div className="mt-2 font-mono text-[52px] font-bold tabular-nums leading-none tracking-[-0.035em] sm:text-[62px]">{show(data.spot)}</div>
                  <div className={`mt-[10px] text-[15px] ${changeCls}`}>
                    <span className="font-mono tabular-nums">{changeText}</span>{" "}
                    <span className="text-[#8b8b93]">
                      vs prev close <span className="font-mono tabular-nums">{show(data.prevClose)}</span>
                    </span>
                  </div>
                </div>
                <div className="hidden md:block w-px self-stretch bg-[#232327]" />
                <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 sm:gap-7">
                  <div className="col-span-2 sm:col-span-3 xl:col-span-1">
                    <div className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#8b8b93]">Regime</div>
                    <div>
                      <span className={`mt-2 inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 font-mono text-[13px] font-semibold tabular-nums tracking-[-0.03em] ${regimeCls}`}>
                        {regime}
                      </span>
                    </div>
                    {regimeNote && <div className="mt-[5px] text-[12.5px] text-[#8b8b93]">{regimeNote}</div>}
                  </div>
                  <div>
                    <div className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#8b8b93]">Prev Close</div>
                    <div className="mt-2 font-mono text-[26px] font-bold tabular-nums tracking-[-0.02em] sm:text-[28px]">{show(data.prevClose)}</div>
                    <div className="mt-[5px] text-[12.5px] text-[#8b8b93]">4:00 PM ET</div>
                  </div>
                  <div>
                    <div className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#8b8b93]">{monOpenDated}</div>
                    <div className="mt-2 font-mono text-[26px] font-bold tabular-nums tracking-[-0.02em] sm:text-[28px]">
                      {isMissing(data.mondayOpen) ? NA : data.mondayOpen}
                    </div>
                    <div className="mt-[5px] font-mono text-[12.5px] tabular-nums text-[#8b8b93]">{weekRangeLabel(data.weeklyExp)}</div>
                  </div>
                </div>
              </div>

              <div ref={barRef}>
                <RangeBar width={barW} spot={spotN} daily={dailyN} weekly={weeklyN} putWall={putN} callWall={callN} />
              </div>
            </div>

            {/* Levels grid */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-5">
              <Column title="Resistance" color="#5BD75B">
                <Tile
                  name="Call Wall"
                  value={show(data.callWall)}
                  valueClass="text-[#5BD75B]"
                  meta={<span>All exp</span>}
                  pct={pctFromSpot(data.callWall, data.spot)}
                  tag={<><MovedTag history={history} wallKey="callWall" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="callWall" /></>}
                  pctClass="text-[#5BD75B]"
                />
                <Tile
                  name="ST Call Wall"
                  value={show(data.shortCallWall)}
                  valueClass="text-[#5BD75B]"
                  meta={<span className="font-mono tabular-nums">Exp {shortExp}</span>}
                  pct={pctFromSpot(data.shortCallWall, data.spot)}
                  tag={<><MovedTag history={history} wallKey="shortCallWall" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="shortCallWall" /></>}
                  pctClass="text-[#5BD75B]"
                />
              </Column>

              <Column title="Support" color="#EF4444">
                <Tile
                  name="Put Wall"
                  value={show(data.putWall)}
                  valueClass="text-[#EF4444]"
                  meta={<span>All exp</span>}
                  pct={pctFromSpot(data.putWall, data.spot)}
                  tag={<><MovedTag history={history} wallKey="putWall" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="putWall" /></>}
                  pctClass="text-[#EF4444]"
                />
                <Tile
                  name="ST Put Wall"
                  value={show(data.shortPutWall)}
                  valueClass="text-[#EF4444]"
                  meta={<span className="font-mono tabular-nums">Exp {shortExp}</span>}
                  pct={pctFromSpot(data.shortPutWall, data.spot)}
                  tag={<><MovedTag history={history} wallKey="shortPutWall" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="shortPutWall" /></>}
                  pctClass="text-[#EF4444]"
                />
              </Column>

              <Column title="Magnets & Pivots" color="#a78bfa">
                <Tile
                  name="Gamma Level"
                  value={show(data.odteWall)}
                  meta={
                    <span className="font-mono tabular-nums">
                      Exp {shortExp}
                      {data.odteIsToday ? " (today)" : ""}
                    </span>
                  }
                  pct={pctFromSpot(data.odteWall, data.spot)}
                  tag={<><MovedTag history={history} wallKey="gammaLevel" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="gammaLevel" /></>}
                />
                <Tile name="Max Pain" value={show(data.maxPain)} meta={<span className="font-mono tabular-nums">Exp {shortExp}</span>} pct={pctFromSpot(data.maxPain, data.spot)} tag={<><MovedTag history={history} wallKey="maxPain" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="maxPain" /></>} />
                <Tile name="HVL" value={show(data.hvl)} meta={<span>Highest total OI</span>} pct={pctFromSpot(data.hvl, data.spot)} tag={<><MovedTag history={history} wallKey="hvl" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="hvl" /></>} />
              </Column>
            </div>

            {/* Net GEX */}
            <section className="mt-4 overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013]">
              <div className="flex items-center gap-[10px] border-b border-[#1f1f23] px-5 sm:px-[22px] py-[15px] text-xs font-bold uppercase tracking-[0.16em] text-[#22d3ee]">
                <i className="h-[14px] w-[3px] rounded-sm bg-[#22d3ee]" />
                Net GEX
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2">
              <div>
                <Tile
                  name="Net GEX +"
                  value={show(data.netGexPos)}
                  valueClass="text-[#5BD75B]"
                  meta={<span>All exp</span>}
                  pct={pctFromSpot(data.netGexPos, data.spot)}
                  tag={<><NetGexMovedTag history={history} levelKey="netGexPos" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="netGexPos" /></>}
                  pctClass="text-[#5BD75B]"
                />
                <Tile
                  name="Net GEX −"
                  value={show(data.netGexNeg)}
                  valueClass="text-[#EF4444]"
                  meta={<span>All exp</span>}
                  pct={pctFromSpot(data.netGexNeg, data.spot)}
                  tag={<><NetGexMovedTag history={history} levelKey="netGexNeg" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="netGexNeg" /></>}
                  pctClass="text-[#EF4444]"
                />
                <Tile
                  name="Gamma Flip"
                  value={show(data.gammaFlip)}
                  meta={<span>All exp</span>}
                  pct={pctFromSpot(data.gammaFlip, data.spot)}
                  tag={<><NetGexMovedTag history={history} levelKey="gammaFlip" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="gammaFlip" /></>}
                  note={isMissing(data.gammaFlip) ? data.gammaFlipNote : ""}
                />
                <RegimeLine total={data.netGexTotal} scope="All exp" />
              </div>

              <div className="border-t border-[#1f1f23] lg:border-l lg:border-t-0">
                <Tile
                  name="Net GEX +"
                  value={show(data.stNetGexPos)}
                  valueClass="text-[#5BD75B]"
                  meta={<span className="font-mono tabular-nums">Exp {shortExp}</span>}
                  pct={pctFromSpot(data.stNetGexPos, data.spot)}
                  tag={<><NetGexMovedTag history={history} levelKey="stNetGexPos" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="stNetGexPos" /></>}
                  pctClass="text-[#5BD75B]"
                />
                <Tile
                  name="Net GEX −"
                  value={show(data.stNetGexNeg)}
                  valueClass="text-[#EF4444]"
                  meta={<span className="font-mono tabular-nums">Exp {shortExp}</span>}
                  pct={pctFromSpot(data.stNetGexNeg, data.spot)}
                  tag={<><NetGexMovedTag history={history} levelKey="stNetGexNeg" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="stNetGexNeg" /></>}
                  pctClass="text-[#EF4444]"
                />
                <Tile
                  name="Gamma Flip"
                  value={show(data.stGammaFlip)}
                  meta={<span className="font-mono tabular-nums">Exp {shortExp}</span>}
                  pct={pctFromSpot(data.stGammaFlip, data.spot)}
                  tag={<><NetGexMovedTag history={history} levelKey="stGammaFlip" /><CloseTag history={history} closeWeek={data.closeWeek} levelKey="stGammaFlip" /></>}
                  note={isMissing(data.stGammaFlip) ? data.stGammaFlipNote : ""}
                />
                <RegimeLine total={data.stNetGexTotal} scope={`Exp ${shortExp}`} />
              </div>
              </div>
            </section>

            {/* Expected range */}
            <section className="mt-4 overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013]">
              <div className="flex items-center gap-[10px] border-b border-[#1f1f23] px-5 sm:px-[22px] py-[15px] text-xs font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">
                <i className="h-[14px] w-[3px] rounded-sm bg-[#e4e4e7]" />
                Expected Range
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3">
                <div className="px-5 sm:px-[22px] py-4">
                  <div className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#8b8b93]">Daily Expected Move</div>
                  <div className="mt-2 font-mono text-[32px] font-bold tabular-nums leading-none tracking-[-0.03em] sm:text-[34px]">{moveMoney(data.dailyMove)}</div>
                  <div className="mt-[10px] text-[17px] font-semibold">
                    <span className="mr-[10px] text-xs font-semibold uppercase tracking-[0.08em] text-[#8b8b93]">Range</span>
                    <span className="font-mono tabular-nums">{rangeText(dailyN)}</span>
                  </div>
                </div>
                <div className="border-t border-[#1a1a1e] px-5 sm:border-l sm:border-t-0 sm:px-[22px] py-4">
                  <div className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#8b8b93]">Weekly Expected Move</div>
                  <div className="mt-2 font-mono text-[32px] font-bold tabular-nums leading-none tracking-[-0.03em] sm:text-[34px]">{moveMoney(data.weeklyMove)}</div>
                  <div className="mt-[10px] text-[17px] font-semibold">
                    <span className="mr-[10px] text-xs font-semibold uppercase tracking-[0.08em] text-[#8b8b93]">Range</span>
                    <span className="font-mono tabular-nums">{rangeText(weeklyN)}</span>
                  </div>
                </div>
                <div className="border-t border-[#1a1a1e] px-5 sm:border-l sm:border-t-0 sm:px-[22px] py-4">
                  <div className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#8b8b93]">Week</div>
                  <div className="mt-3 font-mono text-[22px] font-bold tabular-nums leading-none tracking-[-0.01em] sm:text-2xl">{weekRangeLabel(data.weeklyExp)}</div>
                  <div className="mt-[10px] text-sm text-[#a1a1aa]">
                    {monOpenLabel} <b className="font-mono font-bold tabular-nums text-[#f4f4f5]">{monOpenValue}</b>
                  </div>
                </div>
              </div>
            </section>

            {/* Change logs side by side below Expected Range: Net GEX (left) | Walls (right); stacked on narrow screens */}
            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
              <NetGexChangesLog history={history} symbol={data.symbol} />
              <WallChangesLog history={history} symbol={data.symbol} />
            </div>

            {/* Biggest level moves since Monday (from the week's daily records) */}
            <WeekSummaryLine closeWeek={data.closeWeek} symbol={data.symbol} />
          </>
        )}
      </main>
    </div>
  );
}
