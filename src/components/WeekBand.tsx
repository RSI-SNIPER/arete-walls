"use client";

// "This Week" wall band chart (inline SVG, no chart library).
//   - shaded band between the put wall and the call wall (step lines)
//   - SPY/ticker price line (15-minute bars from the server; omitted when unavailable)
//   - dashed gamma flip step line
//   - optional Net GEX + / - step lines (toggle, off by default)
//   - rings on major moves (>= 0.5% of spot) with their size; tap/hover a ring for details
//   - day separators Mon-Fri, right-edge end labels, summary tiles and major-move chips
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtStrike } from "@/lib/wallHistory";
import { DAY_END_MIN, DAY_START_MIN, type ChartKey, type ChartMove, type CloseWeek, type WeekChart } from "@/lib/closeWeek";

const MINUS = "\u2212";
const COLORS: Record<ChartKey, string> = {
  callWall: "#5BD75B",
  putWall: "#EF4444",
  gammaFlip: "#a78bfa",
  netGexPos: "#22d3ee",
  netGexNeg: "#f472b6",
};
const NAMES: Record<ChartKey, string> = {
  callWall: "Call Wall",
  putWall: "Put Wall",
  gammaFlip: "Gamma Flip",
  netGexPos: "Net GEX +",
  netGexNeg: "Net GEX \u2212",
};
const SHORT_NAMES: Record<ChartKey, string> = { callWall: "Call", putWall: "Put", gammaFlip: "Flip", netGexPos: "NG+", netGexNeg: "NG\u2212" };
const PRICE_COLOR = "#f4f4f5";

const trim = (n: number) => Number(n.toFixed(2));
const sgn = (n: number) => (n > 0 ? "+" : n < 0 ? MINUS : "") + fmtStrike(Math.abs(trim(n)));
const dcol = (n: number) => (n > 0 ? "#5BD75B" : n < 0 ? "#EF4444" : "#8b8b93");

const addDays = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const wdShort = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
const mmdd = (d: string) => d.slice(5, 7) + "/" + d.slice(8, 10);
const clock = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};
const whenOf = (d: string, m: number) => `${wdShort(d)} ${clock(m)}`;

const etFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function etParts(sec: number): { d: string; m: number } {
  const p = etFmt.formatToParts(new Date(sec * 1000));
  const g = (t: string) => p.find((x) => x.type === t)?.value || "00";
  return { d: `${g("year")}-${g("month")}-${g("day")}`, m: parseInt(g("hour"), 10) * 60 + parseInt(g("minute"), 10) };
}

function niceTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / Math.max(1, count);
  const steps = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  const step = steps.find((s) => s >= raw) || steps[steps.length - 1];
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(trim(v));
  return out;
}

type Sel = { key: ChartKey; i: number };

export function WeekBand({ chart, symbol }: { chart: WeekChart; symbol: string }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(1100);
  const [showNg, setShowNg] = useState(false);
  const [sel, setSel] = useState<Sel | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth) || 1100));
    ro.observe(el);
    setW(Math.round(el.clientWidth) || 1100);
    return () => ro.disconnect();
  }, []);

  const narrow = w < 560;
  const H = narrow ? 300 : 460;
  const pad = narrow ? { l: 46, r: 10, t: 14, b: 28 } : { l: 60, r: 132, t: 18, b: 34 };
  const fs = narrow ? 10 : 12;
  const monday = chart.monday;
  const days = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));

  const dayX = (d: string, m: number) => {
    const idx = Math.min(4, Math.max(0, dayDiff(monday, d)));
    const f = dayDiff(monday, d) > 4 ? 1 : Math.min(1, Math.max(0, (m - DAY_START_MIN) / (DAY_END_MIN - DAY_START_MIN)));
    return idx + f;
  };
  const nowX = dayX(chart.now[0], chart.now[1]);

  const keys: ChartKey[] = (["callWall", "putWall", "gammaFlip", ...(showNg ? ["netGexPos", "netGexNeg"] : [])] as ChartKey[]).filter((k) => chart.levels[k]);

  const bars = useMemo(() => {
    const out: { x: number; d: string; px: number }[] = [];
    for (const [sec, px] of chart.bars || []) {
      const { d, m } = etParts(sec);
      const di = dayDiff(monday, d);
      if (di < 0 || di > 4) continue;
      out.push({ x: dayX(d, m), d, px });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart.bars, monday]);

  // value domain
  const vals: number[] = [];
  for (const k of keys) chart.levels[k]!.pts.forEach((p) => vals.push(p[2]));
  bars.forEach((b) => vals.push(b.px));
  if (!vals.length) return null;
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const padV = Math.max((hi - lo) * 0.08, 1);
  lo -= padV;
  hi += padV;
  const plotW = Math.max(50, w - pad.l - pad.r);
  const X = (x: number) => pad.l + (x / 5) * plotW;
  const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const ticks = niceTicks(lo, hi, narrow ? 4 : 8);

  const stepAt = (k: ChartKey, x: number) => {
    const pts = chart.levels[k]!.pts;
    let v = pts[0][2];
    for (const p of pts) if (dayX(p[0], p[1]) <= x + 1e-9) v = p[2];
    return v;
  };
  const stepPath = (k: ChartKey) => {
    const pts = chart.levels[k]!.pts;
    const x0 = dayX(pts[0][0], pts[0][1]);
    let d = `M${X(x0).toFixed(1)},${Y(pts[0][2]).toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) d += ` H${X(dayX(pts[i][0], pts[i][1])).toFixed(1)} V${Y(pts[i][2]).toFixed(1)}`;
    return d + ` H${X(Math.max(nowX, x0)).toFixed(1)}`;
  };
  const call = chart.levels.callWall;
  const put = chart.levels.putWall;
  const bandPath = () => {
    if (!call || !put) return "";
    const x0 = Math.max(dayX(call.pts[0][0], call.pts[0][1]), dayX(put.pts[0][0], put.pts[0][1]));
    const xs = [...new Set([...call.pts, ...put.pts].map((p) => dayX(p[0], p[1])).filter((x) => x > x0 && x < nowX))].sort((a, b) => a - b);
    const x1 = Math.max(nowX, x0);
    let top = `M${X(x0).toFixed(1)},${Y(stepAt("callWall", x0)).toFixed(1)}`;
    for (const x of xs) top += ` H${X(x).toFixed(1)} V${Y(stepAt("callWall", x)).toFixed(1)}`;
    top += ` H${X(x1).toFixed(1)}`;
    let bot = ` L${X(x1).toFixed(1)},${Y(stepAt("putWall", x1)).toFixed(1)}`;
    for (let i = xs.length - 1; i >= 0; i--) bot += ` H${X(xs[i]).toFixed(1)} V${Y(stepAt("putWall", i > 0 ? xs[i - 1] : x0)).toFixed(1)}`;
    return top + bot + ` H${X(x0).toFixed(1)} Z`;
  };
  // price line, one segment per day (no line across the overnight gap)
  const priceD = (() => {
    let d = "";
    let prev = "";
    for (const b of bars) {
      d += `${b.d === prev ? "L" : "M"}${X(b.x).toFixed(1)},${Y(b.px).toFixed(1)} `;
      prev = b.d;
    }
    return d;
  })();
  const lastBar = bars[bars.length - 1];

  // end labels (right edge) with simple collision avoidance
  const endItems: { y: number; color: string; text: string }[] = [];
  for (const k of keys) endItems.push({ y: Y(chart.levels[k]!.pts[chart.levels[k]!.pts.length - 1][2]), color: COLORS[k], text: `${SHORT_NAMES[k]} ${fmtStrike(chart.levels[k]!.pts[chart.levels[k]!.pts.length - 1][2])}` });
  if (lastBar) endItems.push({ y: Y(lastBar.px), color: PRICE_COLOR, text: `${symbol} ${lastBar.px.toFixed(2)}` });
  endItems.sort((a, b) => a.y - b.y);
  for (let i = 1; i < endItems.length; i++) if (endItems[i].y - endItems[i - 1].y < 15) endItems[i].y = endItems[i - 1].y + 15;

  // summary
  const now = (k: ChartKey) => chart.levels[k]!.pts[chart.levels[k]!.pts.length - 1][2];
  const startDay = wdShort(chart.firstDay);
  const widthStart = call && put ? call.start - put.start : null;
  const widthNow = call && put ? now("callWall") - now("putWall") : null;
  const allMoves: (ChartMove & { key: ChartKey; i: number })[] = [];
  for (const k of keys) chart.levels[k]!.moves.forEach((m, i) => allMoves.push({ ...m, key: k, i }));
  const majors = allMoves.filter((m) => m.major).sort((a, b) => (a.d === b.d ? a.m - b.m : a.d < b.d ? -1 : 1));
  const selMove = sel && keys.includes(sel.key) ? chart.levels[sel.key]!.moves[sel.i] : null;
  const gid = `band-grad-${symbol}`;

  const tile = (label: string, value: React.ReactNode) => (
    <div className="border-l border-[#1a1a1e] px-5 sm:px-[22px] py-3 first:border-l-0 max-sm:[&:nth-child(odd)]:border-l-0 max-sm:[&:nth-child(n+3)]:border-t max-sm:border-t-[#1a1a1e]">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8b8b93]">{label}</div>
      <div className="mt-[6px] font-mono text-[16px] font-bold tabular-nums leading-tight text-[#f4f4f5] sm:text-[18px]">{value}</div>
    </div>
  );
  const arrow = <span className="mx-1 font-normal text-[#71717a]">&rarr;</span>;

  return (
    <>
      <div className="px-3 sm:px-[22px] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Chip color={PRICE_COLOR} label={`${symbol} price`} dim={!bars.length} />
          <Chip color={COLORS.callWall} label="Call Wall" />
          <Chip color={COLORS.putWall} label="Put Wall" />
          <Chip color={COLORS.gammaFlip} label="Gamma Flip" dashed />
          <span className="inline-flex items-center gap-[7px] rounded-full border border-[#2a2a30] bg-[#16161a] px-[11px] py-[3px] font-mono text-[12px] tabular-nums text-[#e4e4e7]">
            <span className="inline-block h-[10px] w-[14px] rounded-[2px] border border-[#5BD75B55]" style={{ background: "linear-gradient(#5BD75B66,#EF444466)" }} />
            Put&ndash;Call band
          </span>
          <button
            type="button"
            aria-pressed={showNg}
            onClick={() => setShowNg((v) => !v)}
            className={`inline-flex items-center gap-[7px] rounded-full border px-[11px] py-[3px] font-mono text-[12px] tabular-nums transition-colors ${showNg ? "border-[#22d3ee]/60 bg-[#22d3ee]/10 text-[#e4e4e7]" : "border-dashed border-[#2a2a30] bg-transparent text-[#71717a] hover:text-[#a1a1aa]"}`}
          >
            <span className="inline-block h-[3px] w-[8px] rounded-sm" style={{ background: COLORS.netGexPos, opacity: showNg ? 1 : 0.45 }} />
            <span className="inline-block h-[3px] w-[8px] rounded-sm" style={{ background: COLORS.netGexNeg, opacity: showNg ? 1 : 0.45 }} />
            Net GEX +/&minus; {showNg ? "on" : "off"}
          </button>
          {!bars.length && <span className="text-[11px] text-[#71717a]">Price unavailable &middot; showing levels only</span>}
        </div>
      </div>

      <div ref={wrapRef} className="px-1 sm:px-[14px] pt-1">
        <svg viewBox={`0 0 ${w} ${H}`} width={w} height={H} className="block max-w-full" fontFamily="var(--font-mono), ui-monospace, monospace" role="img" aria-label={`${symbol} week chart: put wall to call wall band, price, gamma flip`}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#5BD75B" stopOpacity="0.20" />
              <stop offset="0.5" stopColor="#8bd48b" stopOpacity="0.07" />
              <stop offset="1" stopColor="#EF4444" stopOpacity="0.20" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} stroke="#1a1a1e" />
              <text x={pad.l - 7} y={Y(t) + 4} textAnchor="end" fill="#71717a" fontSize={fs}>{t}</text>
            </g>
          ))}
          {call && put && <path d={bandPath()} fill={`url(#${gid})`} />}
          {days.map((d, i) => (
            <g key={d}>
              {i > 0 && <line x1={X(i)} x2={X(i)} y1={pad.t} y2={H - pad.b} stroke="#26262c" strokeDasharray="3 4" />}
              <text x={X(i + 0.5)} y={H - pad.b + (narrow ? 17 : 21)} textAnchor="middle" fontSize={fs} fill={i + 0.5 <= nowX + 0.5 && dayDiff(monday, chart.now[0]) >= i ? (dayDiff(monday, chart.now[0]) === i ? "#e4e4e7" : "#8b8b93") : "#3f3f46"}>
                {wdShort(d)}{narrow ? "" : " " + mmdd(d)}
              </text>
            </g>
          ))}
          {keys.includes("netGexPos") && <path d={stepPath("netGexPos")} fill="none" stroke={COLORS.netGexPos} strokeWidth={narrow ? 1.5 : 1.8} />}
          {keys.includes("netGexNeg") && <path d={stepPath("netGexNeg")} fill="none" stroke={COLORS.netGexNeg} strokeWidth={narrow ? 1.5 : 1.8} />}
          {call && <path d={stepPath("callWall")} fill="none" stroke={COLORS.callWall} strokeWidth={narrow ? 1.8 : 2.2} />}
          {put && <path d={stepPath("putWall")} fill="none" stroke={COLORS.putWall} strokeWidth={narrow ? 1.8 : 2.2} />}
          {chart.levels.gammaFlip && <path d={stepPath("gammaFlip")} fill="none" stroke={COLORS.gammaFlip} strokeWidth={narrow ? 1.5 : 1.8} strokeDasharray="6 4" />}
          {priceD && <path d={priceD} fill="none" stroke={PRICE_COLOR} strokeWidth={narrow ? 1.4 : 1.7} strokeLinejoin="round" />}
          {lastBar && <circle cx={X(lastBar.x)} cy={Y(lastBar.px)} r={3.5} fill="#fff" />}
          {/* in-band width labels (desktop only) */}
          {!narrow && call && put && days.map((d, i) => {
            const x = i + 0.62;
            const x0 = Math.max(dayX(call.pts[0][0], call.pts[0][1]), dayX(put.pts[0][0], put.pts[0][1]));
            if (x > nowX || x < x0) return null; // no band on days before the week data starts
            return (
              <text key={d} x={X(x)} y={Y(stepAt("callWall", x)) + 22} textAnchor="middle" fontSize={11} fill="#a1a1aa" opacity={0.85}>
                band {fmtStrike(trim(stepAt("callWall", x) - stepAt("putWall", x)))}
              </text>
            );
          })}
          {/* moves */}
          {keys.map((k) =>
            chart.levels[k]!.moves.map((m, i) => {
              const cx = X(dayX(m.d, m.m));
              const cy = Y(m.to);
              const c = COLORS[k];
              const isSel = sel?.key === k && sel.i === i;
              if (!m.major) return <circle key={`${k}-${i}`} cx={cx} cy={cy} r={narrow ? 2.5 : 3} fill="#101013" stroke={c} strokeWidth={1.4} />;
              return (
                <g key={`${k}-${i}`} style={{ cursor: "pointer" }} onClick={() => setSel(isSel ? null : { key: k, i })} onMouseEnter={() => !narrow && setSel({ key: k, i })}>
                  <circle cx={cx} cy={cy} r={16} fill="transparent" />
                  <circle cx={cx} cy={cy} r={isSel ? 8 : narrow ? 6 : 6.5} fill="#101013" stroke={isSel ? "#fff" : c} strokeWidth={2} />
                  <circle cx={cx} cy={cy} r={2.3} fill={c} />
                  {!narrow && (
                    <text x={cx} y={cy + (m.delta > 0 ? -12 : 19)} textAnchor="middle" fontSize={11} fontWeight={600} fill={c}>
                      {sgn(m.delta)}
                    </text>
                  )}
                </g>
              );
            })
          )}
          {!narrow && endItems.map((it) => (
            <text key={it.text} x={X(5) + 8} y={it.y + 4} fontSize={12} fontWeight={600} fill={it.color}>{it.text}</text>
          ))}
        </svg>
      </div>

      {/* move details: tap a ring (phone) or hover/click (desktop) */}
      <div className="min-h-[34px] px-5 sm:px-[22px] pb-2 pt-1 text-[12.5px]">
        {sel && selMove ? (
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[#2a2a30] bg-[#16161a] px-3 py-[5px] font-mono tabular-nums">
            <b style={{ color: COLORS[sel.key] }}>{NAMES[sel.key]}</b>
            <span className="text-[#a1a1aa]">{whenOf(selMove.d, selMove.m)} ET{selMove.kind === "overnight" ? " (vs prior close)" : ""}</span>
            <span>
              <span className="text-[#8b8b93]">{fmtStrike(selMove.from)}</span>
              {arrow}
              <b className="text-white">{fmtStrike(selMove.to)}</b>
            </span>
            <b style={{ color: dcol(selMove.delta) }}>{sgn(selMove.delta)}</b>
            <span className="text-[#71717a]">{((Math.abs(selMove.delta) / chart.spot) * 100).toFixed(2)}% of spot</span>
          </span>
        ) : (
          <span className="text-[#52525b]">{majors.length ? (narrow ? "Tap a ring for details" : "Hover a ring for details") : "No major moves yet this week"}</span>
        )}
      </div>

      <div className="grid grid-cols-2 border-t border-[#1f1f23] sm:grid-cols-4">
        {tile(`Band width, ${startDay}${narrow ? "" : " \u2192 now"}`, widthStart !== null && widthNow !== null ? (
          <>
            {fmtStrike(trim(widthStart))}
            {arrow}
            {fmtStrike(trim(widthNow))}
            <span className="ml-2 text-[13px]" style={{ color: dcol(widthNow - widthStart) }}>{widthNow - widthStart === 0 ? "0" : sgn(widthNow - widthStart)}</span>
          </>
        ) : "\u2014")}
        {tile("Call Wall", call ? (<>{fmtStrike(call.start)}{arrow}<span style={{ color: COLORS.callWall }}>{fmtStrike(now("callWall"))}</span></>) : "\u2014")}
        {tile("Put Wall", put ? (<>{fmtStrike(put.start)}{arrow}<span style={{ color: COLORS.putWall }}>{fmtStrike(now("putWall"))}</span></>) : "\u2014")}
        {tile("Gamma Flip", chart.levels.gammaFlip ? (<>{fmtStrike(trim(chart.levels.gammaFlip.start))}{arrow}<span style={{ color: COLORS.gammaFlip }}>{fmtStrike(trim(now("gammaFlip")))}</span></>) : "\u2014")}
      </div>

      <div className="border-t border-[#1f1f23]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-5 sm:px-[22px] pb-1 pt-[10px] text-[11px] font-bold uppercase tracking-[0.14em] text-[#a1a1aa]">
          <span>Major moves</span>
          <span className="text-[11px] font-normal normal-case tracking-normal text-[#71717a]">
            ring on the chart = move of <span className="font-mono tabular-nums">{(chart.minPct * 100).toFixed(1)}%</span>+ of spot
          </span>
        </div>
        {majors.length === 0 ? (
          <div className="px-5 sm:px-[22px] pb-3 pt-1 text-[13px] text-[#8b8b93]">
            No <span className="font-mono">{symbol}</span> level has moved <span className="font-mono tabular-nums">{(chart.minPct * 100).toFixed(1)}%</span> of spot or more since {startDay}.
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 px-5 sm:px-[22px] pb-4 pt-2">
            {majors.map((m) => {
              const isSel = sel?.key === m.key && sel.i === m.i;
              return (
                <button
                  type="button"
                  key={`${m.key}-${m.i}`}
                  onClick={() => setSel(isSel ? null : { key: m.key, i: m.i })}
                  className={`inline-flex items-center gap-[7px] rounded-lg border px-[10px] py-[4px] font-mono text-[12.5px] tabular-nums text-[#e4e4e7] ${isSel ? "border-white/60 bg-[#1f1f25]" : "border-[#2a2a30] bg-[#16161a]"}`}
                >
                  <i className="h-2 w-2 rounded-full" style={{ background: COLORS[m.key] }} />
                  {NAMES[m.key]} <b style={{ color: dcol(m.delta) }}>{sgn(m.delta)}</b>
                  <span className="text-[#71717a]">{whenOf(m.d, m.m)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

function Chip({ color, label, dashed, dim }: { color: string; label: string; dashed?: boolean; dim?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-[7px] rounded-full border border-[#2a2a30] bg-[#16161a] px-[11px] py-[3px] font-mono text-[12px] tabular-nums ${dim ? "text-[#71717a]" : "text-[#e4e4e7]"}`}>
      <span className="inline-block h-[3px] w-[14px] rounded-sm" style={dashed ? { background: `repeating-linear-gradient(90deg,${color} 0 4px,transparent 4px 6px)` } : { background: color }} />
      {label}
    </span>
  );
}

// The "This Week" card: header + band chart. Used by the /week page.
export function ThisWeekCard({ closeWeek, symbol }: { closeWeek?: CloseWeek | null; symbol: string }) {
  const c = closeWeek?.chart;
  if (!c) return null;
  const startLabel = `${wdShort(c.firstDay)} ${mmdd(c.firstDay)}`;
  return (
    <section className="overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[#1f1f23] px-5 sm:px-[22px] py-[12px]">
        <div className="flex items-center gap-[10px] text-xs font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">
          <i className="h-[14px] w-[3px] rounded-sm bg-[#a78bfa]" />
          This Week
        </div>
        <span className="text-[11px] text-[#71717a]">
          Since {startLabel} baseline &middot; major move = <span className="font-mono tabular-nums">{(c.minPct * 100).toFixed(1)}%+ of spot (${fmtStrike(Math.round(c.threshold * 100) / 100)})</span>
          {c.barsSource ? ` \u00B7 price ${c.barsSource === "polygon" ? "Polygon" : "Unusual Whales"} 15m` : ""}
        </span>
      </div>
      <WeekBand chart={c} symbol={symbol} />
    </section>
  );
}
