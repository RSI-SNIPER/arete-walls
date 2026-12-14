"use client";

// Last Week and 1 Month presentation for Wall History.
// OHLC marks are the daily bars (pure white). Wall lines are only drawn where a snapshot was saved.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DayRow, HistoryView, Hit, LevelPair, WeekBlock } from "@/lib/historyView";
import { prettyRange, weekdayShort } from "@/lib/historyView";

const NA = "\u2014";
const MINUS = "\u2212";
const CALL = "#5BD75B";
const PUT = "#EF4444";
const HVL = "#c4b5fd";
const PRICE = "#FFFFFF";

const fmtPx = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? NA : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtLvl = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(n)) return NA;
  const digits = Number.isInteger(n) ? 0 : 2;
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: 2 });
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const signed = (n: number, digits = 2) => {
  const body = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (round2(n) === 0) return (0).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (n > 0 ? "+" : MINUS) + body;
};

const tone = (n: number) => (round2(n) > 0 ? CALL : round2(n) < 0 ? PUT : "#8b8b93");

const mmdd = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

const prettyDay = (d: string) => {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dt = new Date(d + "T00:00:00Z");
  return `${months[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
};

type Span = { from: number | null; to: number | null; fromDate: string | null; toDate: string | null };

function priceSpan(weeks: WeekBlock[]): Span {
  let from: number | null = null;
  let to: number | null = null;
  let fromDate: string | null = null;
  let toDate: string | null = null;
  for (const w of weeks) {
    if (w.monOpen != null && from == null) {
      from = w.monOpen;
      fromDate = w.priceFromDate;
    }
    if (w.friClose != null) {
      to = w.friClose;
      toDate = w.priceToDate;
    }
  }
  return { from, to, fromDate, toDate };
}

function levelSpan(weeks: WeekBlock[], key: "call" | "put" | "hvl"): Span {
  let from: number | null = null;
  let to: number | null = null;
  let fromDate: string | null = null;
  let toDate: string | null = null;
  for (const w of weeks) {
    const f = w[`${key}From`];
    const t = w[`${key}To`];
    const fd = w[`${key}FromDate`];
    const td = w[`${key}ToDate`];
    if (f != null && from == null) {
      from = f;
      fromDate = fd;
    }
    if (t != null) {
      to = t;
      toDate = td;
    }
  }
  return { from, to, fromDate, toDate };
}

function sinceText(date: string | null, windowMonday: string) {
  if (!date) return "No wall archive";
  if (date === windowMonday) return "since Mon 7 AM";
  return `since ${prettyDay(date)} 7 AM`;
}

function KpiTile({
  label,
  value,
  from,
  sub,
  subColor,
}: {
  label: string;
  value: string;
  from?: string;
  sub: string;
  subColor?: string;
}) {
  return (
    <article className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-4 py-4 sm:px-5">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#8b8b93]">{label}</div>
      <div className="mt-2 font-mono text-[26px] font-bold tabular-nums leading-none tracking-[-0.03em] text-white sm:text-[30px]">{value}</div>
      {from && <div className="mt-1.5 font-mono text-[12.5px] tabular-nums text-[#8b8b93]">{from}</div>}
      <div className="mt-1 font-mono text-[12.5px] font-semibold tabular-nums" style={{ color: subColor || "#8b8b93" }}>
        {sub}
      </div>
    </article>
  );
}

function KpiRow({ weeks, mode }: { weeks: WeekBlock[]; mode: "week" | "month" }) {
  const price = priceSpan(weeks);
  const call = levelSpan(weeks, "call");
  const put = levelSpan(weeks, "put");
  const hvl = levelSpan(weeks, "hvl");
  const windowMonday = weeks[0]?.monday || "";
  const priceDelta = price.from != null && price.to != null ? price.to - price.from : null;
  const pricePct = priceDelta != null && price.from ? (priceDelta / price.from) * 100 : null;
  const openIsMon = price.fromDate ? weekdayShort(price.fromDate).startsWith("Mon") : false;
  const closeIsFri = price.toDate ? weekdayShort(price.toDate).startsWith("Fri") : false;
  const priceLabel = mode === "month" ? "4-week move" : openIsMon && closeIsFri ? "Mon open → Fri close" : "Week open → close";
  const priceSub =
    priceDelta == null || pricePct == null
      ? "No price bars"
      : mode === "month"
        ? `${signed(priceDelta)} · ${signed(pricePct)}% since ${price.fromDate ? prettyDay(price.fromDate) : "open"}`
        : `${signed(priceDelta)} · ${signed(pricePct)}% on the week`;

  const wallSub = (span: Span) => {
    if (span.from == null || span.to == null) return { text: "No wall archive", color: "#8b8b93" };
    const d = span.to - span.from;
    return { text: `${round2(d) === 0 ? "0.00" : signed(d)} ${sinceText(span.fromDate, windowMonday)}`, color: tone(d) };
  };

  const tile = (label: string, span: Span) => {
    const sub = wallSub(span);
    return (
      <KpiTile
        label={label}
        value={fmtLvl(span.to)}
        from={span.from != null ? `from ${fmtLvl(span.from)}` : undefined}
        sub={sub.text}
        subColor={sub.color}
      />
    );
  };

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiTile
        label={priceLabel}
        value={fmtPx(price.to)}
        from={price.from != null ? `from ${fmtPx(price.from)}` : undefined}
        sub={priceSub}
        subColor={priceDelta == null ? "#8b8b93" : tone(priceDelta)}
      />
      {tile("Call wall", call)}
      {tile("Put wall", put)}
      {tile("HVL", hvl)}
    </div>
  );
}

function Note({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p className="rounded-xl border border-[#2a2a30] bg-[#101013] px-4 py-3 text-[12.5px] leading-relaxed text-[#a1a1aa]">{text}</p>
  );
}

const FOOT =
  "Held = price touched within 0.25% of the 7 AM wall and closed back on the near side. Breached = closed beyond it. Daily EM = prior close × IV ÷ √252. Weekly EM = daily × √5, centred on the prior Friday close.";

function Footnote() {
  return <p className="px-1 text-[11px] leading-relaxed text-[#71717a]">{FOOT}</p>;
}

function pillClass(kind: "held" | "inside" | "breached" | "outside" | "muted") {
  if (kind === "held" || kind === "inside") return "border-[#5BD75B]/50 bg-[#5BD75B]/10 text-[#5BD75B]";
  if (kind === "breached") return "border-[#EF4444]/50 bg-[#EF4444]/10 text-[#fca5a5]";
  if (kind === "outside") return "border-[#f59e0b]/50 bg-[#f59e0b]/10 text-[#fbbf24]";
  return "border-[#2a2a30] bg-[#141417] text-[#71717a]";
}

function DayPills({ days, mode }: { days: DayRow[]; mode: "em" | "call" | "put" }) {
  return (
    <div className="grid grid-cols-5 gap-1.5">
      {days.map((d) => {
        let label = NA;
        let kind: "held" | "inside" | "breached" | "outside" | "muted" = "muted";
        if (d.status === "closed") label = "Closed";
        else if (d.status === "upcoming") label = NA;
        else if (mode === "em") {
          if (d.insideEm === true) {
            label = "Inside";
            kind = "inside";
          } else if (d.insideEm === false) {
            label = "Outside";
            kind = "outside";
          }
        } else {
          const hit = mode === "call" ? d.callHit : d.putHit;
          if (hit === "held") {
            label = "Held";
            kind = "held";
          } else if (hit === "breached") {
            label = "Breached";
            kind = "breached";
          } else if (!d.archived && d.bar) label = "—";
        }
        return (
          <div key={d.date} className={`rounded-lg border px-1 py-1.5 text-center font-mono tabular-nums ${pillClass(kind)}`}>
            <div className="text-[9px] font-semibold uppercase tracking-[0.08em] opacity-80">{d.weekday}</div>
            <div className="mt-0.5 text-[10px] font-semibold leading-tight">{label}</div>
          </div>
        );
      })}
    </div>
  );
}

function EmCard({ week }: { week: WeekBlock }) {
  const tested = week.dailyWithEm;
  const c = week.weeklyCenter;
  const em = week.weeklyEm;
  const lo = week.weekLow;
  const hi = week.weekHigh;
  const close = week.friClose;
  let track: ReactNode = null;
  if (c != null && lo != null && hi != null) {
    const emLo = em != null ? c - em : lo;
    const emHi = em != null ? c + em : hi;
    const pad = Math.max((Math.max(emHi, hi) - Math.min(emLo, lo)) * 0.06, 0.5);
    const min = Math.min(emLo, lo, c) - pad;
    const max = Math.max(emHi, hi, c) + pad;
    const x = (v: number) => ((v - min) / (max - min || 1)) * 100;
    track = (
      <div className="mt-4">
        <div className="relative h-8">
          <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[#1c1c20]" />
          {em != null && (
            <div
              className="absolute top-1/2 h-[7px] -translate-y-1/2 rounded-full bg-[#5BD75B]/25"
              style={{ left: `${x(c - em)}%`, width: `${Math.max(0, x(c + em) - x(c - em))}%` }}
            />
          )}
          <Tick x={x(lo)} title={`Low ${fmtPx(lo)}`} />
          <Tick x={x(hi)} title={`High ${fmtPx(hi)}`} />
          <span className="absolute top-1/2 h-3 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-sm bg-white" style={{ left: `${x(c)}%` }} title={`Prior close ${fmtPx(c)}`} />
          {close != null && (
            <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-[#101013]" style={{ left: `${x(close)}%` }} title={`Close ${fmtPx(close)}`} />
          )}
        </div>
        <div className="mt-1 flex justify-between font-mono text-[10px] tabular-nums text-[#71717a]">
          <span>{em != null ? `−EM ${fmtPx(c - em)}` : `Low ${fmtPx(lo)}`}</span>
          <span>Prior {fmtPx(c)}</span>
          <span>{em != null ? `+EM ${fmtPx(c + em)}` : `High ${fmtPx(hi)}`}</span>
        </div>
      </div>
    );
  }
  const badge =
    week.insideWeekly == null
      ? null
      : week.insideWeekly
        ? "Inside weekly EM"
        : week.exceeded === "low"
          ? "Exceeded low"
          : week.exceeded === "both"
            ? "Exceeded both sides"
            : "Exceeded high";
  const priorMove = close != null && c != null ? close - c : null;
  const priorPct = priorMove != null && c ? (priorMove / c) * 100 : null;

  return (
    <section className="rounded-2xl border border-[#1f1f23] bg-[#101013] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">Expected move vs realized</div>
        {badge && (
          <span className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums ${week.insideWeekly ? pillClass("inside") : pillClass("outside")}`}>
            {badge}
          </span>
        )}
      </div>
      {c != null && (
        <div className="mt-2 text-[12px] text-[#8b8b93]">
          Prior Fri close <span className="font-mono tabular-nums">{fmtPx(c)}</span>
        </div>
      )}
      {track}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Weekly EM" value={em != null && c ? `±${fmtPx(em)}` : NA} sub={em != null && c ? `${((em / c) * 100).toFixed(2)}%` : "Not in archive"} />
        <Stat
          label="Realized range"
          value={week.realizedUp != null && week.realizedDn != null ? `${signed(week.realizedUp)} / ${signed(week.realizedDn)}` : week.weekLow != null ? `${fmtPx(week.weekLow)}–${fmtPx(week.weekHigh)}` : NA}
        />
        <Stat label="Close vs prior" value={priorMove == null || priorPct == null ? NA : `${signed(priorMove)} · ${signed(priorPct)}%`} color={priorMove == null ? undefined : tone(priorMove)} />
        <Stat label="Daily EM kept" value={tested ? `${week.dailyKept} of ${tested}` : NA} sub={tested ? "days inside" : "No daily EM archive"} />
      </div>
      <div className="mt-4">
        <DayPills days={week.days} mode="em" />
      </div>
    </section>
  );
}

function Tick({ x, title }: { x: number; title: string }) {
  return <span className="absolute top-1/2 h-3.5 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-sm bg-[#a1a1aa]" style={{ left: `${x}%` }} title={title} />;
}

function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#71717a]">{label}</div>
      <div className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-[#f4f4f5]" style={color ? { color } : undefined}>
        {value}
      </div>
      {sub && <div className="font-mono text-[11px] tabular-nums text-[#71717a]">{sub}</div>}
    </div>
  );
}

function HitCard({ week }: { week: WeekBlock }) {
  const callT = week.callHeld + week.callBreached;
  const putT = week.putHeld + week.putBreached;
  const held = week.callHeld + week.putHeld;
  const tested = callT + putT;
  const summary = tested === 0 ? "No wall tests" : `${held} of ${tested} tests held`;
  return (
    <section className="rounded-2xl border border-[#1f1f23] bg-[#101013] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">Wall hit / hold</div>
        <span className="font-mono text-[12px] font-semibold tabular-nums text-[#a1a1aa]">{summary}</span>
      </div>
      <LevelTests name="Call wall" color={CALL} held={week.callHeld} breached={week.callBreached} days={week.days} mode="call" />
      <LevelTests name="Put wall" color={PUT} held={week.putHeld} breached={week.putBreached} days={week.days} mode="put" />
      {week.archivedDays === 0 && week.tradingDays > 0 && (
        <p className="mt-3 text-[12px] text-[#71717a]">No wall archive for this week, so nothing was tested.</p>
      )}
    </section>
  );
}

function LevelTests({
  name,
  color,
  held,
  breached,
  days,
  mode,
}: {
  name: string;
  color: string;
  held: number;
  breached: number;
  days: DayRow[];
  mode: "call" | "put";
}) {
  const tested = held + breached;
  return (
    <div className="mt-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#f4f4f5]">
          <i className="h-[3px] w-3.5 rounded-sm" style={{ background: color }} />
          {name}
        </div>
        <div className="font-mono text-[12px] tabular-nums text-[#a1a1aa]">
          {tested === 0 ? "Not tested" : `Tested ${tested}× · ${held} held · ${breached} breached`}
        </div>
      </div>
      <DayPills days={days} mode={mode} />
    </div>
  );
}

function niceTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / Math.max(1, count);
  const steps = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500];
  const step = steps.find((s) => s >= raw) || steps[steps.length - 1];
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

function EvolutionChart({ weeks, symbol, title }: { weeks: WeekBlock[]; symbol: string; title: string }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(1100);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(Math.max(280, Math.round(el.clientWidth) || 1100)));
    ro.observe(el);
    setW(Math.max(280, Math.round(el.clientWidth) || 1100));
    return () => ro.disconnect();
  }, []);

  const slots = useMemo(() => weeks.flatMap((week) => week.days), [weeks]);
  const month = weeks.length > 1;
  const narrow = w < 640;
  const H = narrow ? 300 : month ? 460 : 420;
  const pad = narrow
    ? { l: 42, r: 8, t: month ? 20 : 12, b: month ? 36 : 28 }
    : { l: 58, r: 112, t: month ? 26 : 14, b: month ? 44 : 32 };

  const vals: number[] = [];
  for (const d of slots) {
    if (d.bar) vals.push(d.bar.o, d.bar.h, d.bar.l, d.bar.c);
    for (const lv of [d.call, d.put, d.hvl]) {
      if (lv) vals.push(lv.open, lv.close);
    }
    if (d.dailyEm && d.priorClose) vals.push(d.priorClose - d.dailyEm, d.priorClose + d.dailyEm);
  }

  const n = Math.max(1, slots.length);
  const plotW = Math.max(40, w - pad.l - pad.r);
  const plotH = H - pad.t - pad.b;
  const X = (slot: number) => pad.l + (slot / n) * plotW;

  if (!vals.length) {
    return (
      <section className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-5 py-10 text-center text-[13px] text-[#8b8b93]">
        No price bars or saved wall snapshots to draw for this range.
      </section>
    );
  }

  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (!(hi > lo)) {
    lo -= 1;
    hi += 1;
  }
  const padV = Math.max((hi - lo) * 0.08, 0.5);
  lo -= padV;
  hi += padV;
  const span = hi - lo || 1;
  const Y = (v: number) => pad.t + (1 - (v - lo) / span) * plotH;
  const ticks = niceTicks(lo, hi, narrow ? 4 : 6);
  const slotW = plotW / n;
  const tickPx = Math.max(3, Math.min(8, slotW * 0.22));
  const sw = slotW < 26 ? 2 : 2.6;

  const wallPath = (pick: (d: DayRow) => LevelPair | null) => {
    const paths: string[] = [];
    let d = "";
    let penY: number | null = null;
    const cmd = (op: "M" | "L", slotX: number, y: number) => {
      d += `${op}${X(slotX).toFixed(1)},${Y(y).toFixed(1)}`;
    };
    slots.forEach((slot, i) => {
      const lv = slot.status === "traded" ? pick(slot) : null;
      if (!lv) {
        if (d) paths.push(d);
        d = "";
        penY = null;
        return;
      }
      const xL = i + 0.06;
      const xM = i + 0.5;
      const xR = i + 0.94;
      if (penY == null) cmd("M", xL, lv.open);
      else {
        cmd("L", xL, penY);
        if (lv.open !== penY) cmd("L", xL, lv.open);
      }
      penY = lv.open;
      if (lv.close !== penY) {
        cmd("L", xM, penY);
        cmd("L", xM, lv.close);
        penY = lv.close;
      }
      cmd("L", xR, penY);
    });
    if (d) paths.push(d);
    return paths;
  };

  const callPaths = wallPath((d) => d.call);
  const putPaths = wallPath((d) => d.put);
  const hvlPaths = wallPath((d) => d.hvl);

  const endItems: { y: number; color: string; text: string }[] = [];
  const lastOf = (pick: (d: DayRow) => number | null) => {
    for (let i = slots.length - 1; i >= 0; i--) {
      const v = pick(slots[i]);
      if (v != null) return v;
    }
    return null;
  };
  const lastCall = lastOf((d) => d.call?.close ?? null);
  const lastPut = lastOf((d) => d.put?.close ?? null);
  const lastHvl = lastOf((d) => d.hvl?.close ?? null);
  const lastPx = lastOf((d) => d.bar?.c ?? null);
  if (!narrow) {
    if (lastCall != null) endItems.push({ y: Y(lastCall), color: CALL, text: `Call ${fmtLvl(lastCall)}` });
    if (lastPut != null) endItems.push({ y: Y(lastPut), color: PUT, text: `Put ${fmtLvl(lastPut)}` });
    if (lastHvl != null) endItems.push({ y: Y(lastHvl), color: HVL, text: `HVL ${fmtLvl(lastHvl)}` });
    if (lastPx != null) endItems.push({ y: Y(lastPx), color: PRICE, text: lastPx.toFixed(2) });
    endItems.sort((a, b) => a.y - b.y);
    for (let i = 1; i < endItems.length; i++) if (endItems[i].y - endItems[i - 1].y < 14) endItems[i].y = endItems[i - 1].y + 14;
  }

  const hoverDay = hover != null ? slots[hover] : null;

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[#1f1f23] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">
          <i className="h-3.5 w-[3px] rounded-sm bg-[#5BD75B]" />
          {title}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#a1a1aa]">
          <Swatch color={CALL} label="Call Wall" />
          <Swatch color={PUT} label="Put Wall" />
          <Swatch color={HVL} label="HVL" dashed />
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-3.5 rounded-[2px] border border-dashed border-[#5BD75B]/60" />
            Daily EM
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2 w-2 rounded-full border border-[#5BD75B]" />
            Tested & held
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2 w-2 rounded-full bg-[#EF4444]" />
            Breached
          </span>
        </div>
      </div>
      <div ref={wrapRef} className="px-1 pt-1 sm:px-2">
        <svg
          viewBox={`0 0 ${w} ${H}`}
          width="100%"
          height={H}
          className="block max-w-full"
          role="img"
          aria-label={`${symbol} ${title}. White marks are the daily open, high, low and close.`}
          fontFamily="var(--font-mono), ui-monospace, monospace"
          onMouseLeave={() => setHover(null)}
        >
          {month &&
            weeks.map((week, wi) => (
              <rect
                key={week.monday}
                x={X(wi * 5)}
                y={pad.t}
                width={X((wi + 1) * 5) - X(wi * 5)}
                height={plotH}
                fill={week.isCurrent ? "rgba(91,215,91,0.045)" : wi % 2 === 0 ? "rgba(255,255,255,0.018)" : "transparent"}
              />
            ))}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} stroke="#1a1a1e" />
              <text x={pad.l - 6} y={Y(t) + 4} textAnchor="end" fill="#71717a" fontSize={narrow ? 10 : 11}>
                {t}
              </text>
            </g>
          ))}
          {month &&
            weeks.map((week, wi) => {
              const wide = slotW * 5 >= 160;
              const text = wide ? `WEEK ${week.index} · ${week.label}${week.isCurrent ? " · THIS WEEK" : ""}` : week.isCurrent ? `W${week.index} now` : `W${week.index}`;
              return (
                <text key={week.monday} x={(X(wi * 5) + X((wi + 1) * 5)) / 2} y={16} textAnchor="middle" fill={week.isCurrent ? CALL : "#8b8b93"} fontSize={10} fontWeight={600}>
                  {text}
                </text>
              );
            })}
          {slots.map((d, i) =>
            d.dailyEm && d.priorClose && d.status === "traded" ? (
              <rect
                key={`em-${d.date}`}
                x={X(i + 0.14)}
                y={Y(d.priorClose + d.dailyEm)}
                width={Math.max(0, X(i + 0.86) - X(i + 0.14))}
                height={Math.max(0, Y(d.priorClose - d.dailyEm) - Y(d.priorClose + d.dailyEm))}
                fill="rgba(91,215,91,0.05)"
                stroke="rgba(91,215,91,0.32)"
                strokeDasharray="3 3"
                rx={2}
              />
            ) : null
          )}
          {hvlPaths.map((p, i) => (
            <path key={`h${i}`} d={p} fill="none" stroke={HVL} strokeWidth={narrow ? 1.3 : 1.6} strokeDasharray="5 4" strokeLinejoin="miter" />
          ))}
          {putPaths.map((p, i) => (
            <path key={`p${i}`} d={p} fill="none" stroke={PUT} strokeWidth={narrow ? 1.8 : 2.2} strokeLinejoin="miter" strokeLinecap="square" />
          ))}
          {callPaths.map((p, i) => (
            <path key={`c${i}`} d={p} fill="none" stroke={CALL} strokeWidth={narrow ? 1.8 : 2.2} strokeLinejoin="miter" strokeLinecap="square" />
          ))}
          {slots.map((d, i) => {
            if (!d.bar || d.status === "upcoming") return null;
            const cx = X(i + 0.5);
            return (
              <g key={`ohlc-${d.date}`} stroke={PRICE} strokeWidth={sw} strokeLinecap="square">
                <line x1={cx} x2={cx} y1={Y(d.bar.h)} y2={Y(d.bar.l)} />
                <line x1={cx - tickPx} x2={cx} y1={Y(d.bar.o)} y2={Y(d.bar.o)} />
                <line x1={cx} x2={cx + tickPx} y1={Y(d.bar.c)} y2={Y(d.bar.c)} />
              </g>
            );
          })}
          {slots.map((d, i) => {
            const marks: { hit: Hit | null; y: number | null }[] = [
              { hit: d.callHit, y: d.call ? Y(d.call.open) : null },
              { hit: d.putHit, y: d.put ? Y(d.put.open) : null },
            ];
            return marks.map((m, k) => {
              if ((m.hit !== "held" && m.hit !== "breached") || m.y == null) return null;
              const held = m.hit === "held";
              return <circle key={`${d.date}-${k}`} cx={X(i + 0.5)} cy={m.y} r={narrow ? 3 : 4} fill={held ? "#101013" : PUT} stroke={held ? CALL : PUT} strokeWidth={1.6} />;
            });
          })}
          {slots.map((d, i) => {
            const boundary = month && i % 5 === 0 && i > 0;
            // On a phone, twenty daily dates collide. One date, centred on each week, stays readable.
            const weekAnchor = narrow && month && i % 5 === 2;
            const monday = weekAnchor ? slots[i - 2] : null;
            return (
              <g key={`ax-${d.date}`}>
                {(i > 0 && !month) || boundary ? <line x1={X(i)} x2={X(i)} y1={pad.t} y2={H - pad.b} stroke={boundary ? "#2a2a30" : "#1f1f23"} /> : null}
                {weekAnchor ? (
                  <text x={X(i + 0.5)} y={H - pad.b + 16} textAnchor="middle" fill="#a1a1aa" fontSize={10}>
                    {mmdd(monday?.date || d.date)}
                  </text>
                ) : !narrow || !month ? (
                  <text x={X(i + 0.5)} y={H - pad.b + (narrow ? 14 : 16)} textAnchor="middle" fill={d.status === "upcoming" ? "#3f3f46" : "#a1a1aa"} fontSize={narrow ? 10 : 11}>
                    {narrow ? d.weekday : month ? d.weekday : `${d.weekday} ${mmdd(d.date)}`}
                  </text>
                ) : null}
                {!narrow && month && (
                  <text x={X(i + 0.5)} y={H - pad.b + 30} textAnchor="middle" fill="#71717a" fontSize={10}>
                    {mmdd(d.date)}
                  </text>
                )}
                <rect
                  x={X(i)}
                  y={pad.t}
                  width={Math.max(1, X(i + 1) - X(i))}
                  height={plotH}
                  fill={hover === i ? "rgba(255,255,255,0.035)" : "transparent"}
                  onMouseEnter={() => setHover(i)}
                  onClick={() => setHover(hover === i ? null : i)}
                />
              </g>
            );
          })}
          {endItems.map((it) => (
            <text key={it.text} x={w - pad.r + 8} y={it.y + 4} fontSize={11} fontWeight={700} fill={it.color}>
              {it.text}
            </text>
          ))}
        </svg>
      </div>
      <div className="min-h-[34px] px-4 pb-3 text-[12.5px] text-[#a1a1aa] sm:px-5">
        {hoverDay ? <HoverReadout day={hoverDay} /> : <span className="text-[#52525b]">Hover a session for the open, high, low and close.</span>}
      </div>
    </section>
  );
}

function Swatch({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i
        className="inline-block h-[3px] w-3.5 rounded-sm"
        style={dashed ? { background: `repeating-linear-gradient(90deg,${color} 0 4px,transparent 4px 7px)` } : { background: color }}
      />
      {label}
    </span>
  );
}

function HoverReadout({ day }: { day: DayRow }) {
  const hit = (name: string, h: Hit | null) => (h === "held" || h === "breached" ? `${name} ${h}` : null);
  const bits = [hit("Call", day.callHit), hit("Put", day.putHit)].filter(Boolean);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
      <b className="text-[#f4f4f5]">
        {day.weekday} {mmdd(day.date)}
      </b>
      {day.bar ? (
        <span>
          O {fmtPx(day.bar.o)} · H {fmtPx(day.bar.h)} · L {fmtPx(day.bar.l)} · C {fmtPx(day.bar.c)}
        </span>
      ) : (
        <span>{day.status === "closed" ? "Market closed" : day.status === "upcoming" ? "Session not open yet" : "No price bar"}</span>
      )}
      {!day.archived && day.bar && <span className="text-[#71717a]">No wall archive</span>}
      {bits.length > 0 && <span>{bits.join(" · ")}</span>}
    </span>
  );
}

function LevelCell({ pair }: { pair: LevelPair | null }) {
  if (!pair) return <span className="text-[#52525b]">{NA}</span>;
  const d = pair.close - pair.open;
  return (
    <div>
      <div className="text-[#e4e4e7]">
        {fmtLvl(pair.open)} <span className="text-[#52525b]">→</span> {fmtLvl(pair.close)}
      </div>
      <div className="font-mono text-[11px] font-semibold tabular-nums" style={{ color: tone(d) }}>
        {round2(d) === 0 ? "unchanged" : signed(d, Number.isInteger(round2(d)) ? 0 : 2)}
      </div>
    </div>
  );
}

function HitLines({ day }: { day: DayRow }) {
  if (day.status === "upcoming") return <span className="text-[#3f3f46]">{NA}</span>;
  if (day.status === "closed") return <span className="text-[#71717a]">Closed</span>;
  if (!day.archived) return <span className="text-[12px] text-[#71717a]">{day.bar ? "No wall archive" : NA}</span>;
  return (
    <div className="flex flex-col gap-1">
      <HitLine name="CW" hit={day.callHit} />
      <HitLine name="PW" hit={day.putHit} />
    </div>
  );
}

function HitLine({ name, hit }: { name: string; hit: Hit | null }) {
  const kind = hit === "held" ? "held" : hit === "breached" ? "breached" : "muted";
  const label = hit === "held" ? "Held" : hit === "breached" ? "Breached" : hit === "not_tested" ? "Not tested" : NA;
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-6 text-[10px] font-semibold text-[#71717a]">{name}</span>
      <span className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${pillClass(kind)}`}>{label}</span>
    </div>
  );
}

function DayTable({ week }: { week: WeekBlock }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1f1f23] px-4 py-3 sm:px-5">
        <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">Day by day</div>
        <div className="text-[11px] text-[#71717a]">{week.label} · 7 AM – 4 PM ET</div>
      </div>
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[960px] border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#71717a]">
              {["Day", "Open → close", "Low → high", "Call wall 7 AM → 4 PM", "Put wall 7 AM → 4 PM", "HVL", "Daily EM", "Realized vs EM", "Hit / hold"].map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold first:pl-5 last:pr-5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono tabular-nums">
            {week.days.map((d) => (
              <tr key={d.date} className="border-t border-[#1a1a1e]">
                <th scope="row" className="whitespace-nowrap px-3 py-2.5 pl-5 text-left font-semibold text-[#f4f4f5]">
                  {d.weekday}
                  <div className="text-[10px] font-medium text-[#71717a]">{mmdd(d.date)}</div>
                </th>
                <td className="whitespace-nowrap px-3 py-2.5">
                  {d.bar && d.change != null && d.changePct != null ? (
                    <>
                      <div>
                        {fmtPx(d.bar.o)} <span className="text-[#52525b]">→</span> {fmtPx(d.bar.c)}
                      </div>
                      <div className="text-[11px] font-semibold" style={{ color: tone(d.change) }}>
                        {signed(d.change)} · {signed(d.changePct)}%
                      </div>
                    </>
                  ) : (
                    <span className="text-[#52525b]">{d.status === "closed" ? "Closed" : NA}</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[#d4d4d8]">
                  {d.bar ? (
                    <>
                      {fmtPx(d.bar.l)} <span className="text-[#52525b]">→</span> {fmtPx(d.bar.h)}
                    </>
                  ) : (
                    NA
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <LevelCell pair={d.call} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <LevelCell pair={d.put} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <LevelCell pair={d.hvl} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[#d4d4d8]">{d.dailyEm != null ? `±${fmtPx(d.dailyEm)}` : NA}</td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  {d.insideEm == null || d.maxExcursion == null || d.excursionPct == null ? (
                    <span className="text-[#52525b]">{NA}</span>
                  ) : (
                    <>
                      <span className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${d.insideEm ? pillClass("inside") : pillClass("outside")}`}>
                        {d.insideEm ? "Inside" : "Outside"}
                      </span>
                      <div className="mt-1 text-[11px] text-[#a1a1aa]">
                        max {fmtPx(d.maxExcursion)} · {Math.round(d.excursionPct)}% of EM
                      </div>
                    </>
                  )}
                </td>
                <td className="px-3 py-2.5 pr-5">
                  <HitLines day={d} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function emResult(week: WeekBlock) {
  if (week.insideWeekly == null) return { label: NA, kind: "muted" as const };
  if (week.insideWeekly) return { label: "Inside", kind: "inside" as const };
  if (week.exceeded === "low") return { label: "Exceeded low", kind: "outside" as const };
  if (week.exceeded === "both") return { label: "Exceeded", kind: "outside" as const };
  return { label: "Exceeded high", kind: "outside" as const };
}

function WeekTable({ weeks }: { weeks: WeekBlock[] }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-[#1f1f23] bg-[#101013]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1f1f23] px-4 py-3 sm:px-5">
        <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#e4e4e7]">Week by week</div>
        <div className="text-[11px] text-[#71717a]">Mon 7 AM → Fri 4 PM ET</div>
      </div>
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[1040px] border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#71717a]">
              {["Week", "Mon open → Fri close", "Call wall Mon → Fri", "Put wall Mon → Fri", "HVL Mon → Fri", "Weekly EM", "Realized range", "EM result", "Hit / hold"].map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold first:pl-5 last:pr-5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono tabular-nums">
            {weeks.map((w) => {
              const result = emResult(w);
              const move = w.monOpen != null && w.friClose != null ? w.friClose - w.monOpen : null;
              const pct = move != null && w.monOpen ? (move / w.monOpen) * 100 : null;
              return (
                <tr key={w.monday} className="border-t border-[#1a1a1e] align-top">
                  <th scope="row" className="whitespace-nowrap px-3 py-3 pl-5 text-left">
                    <div className="font-semibold text-[#f4f4f5]">Week {w.index}</div>
                    <div className="text-[11px] font-medium text-[#71717a]">{prettyRange(w.monday, w.friday)}</div>
                    {w.isCurrent && <div className="mt-1 inline-block whitespace-nowrap rounded-full bg-[#5BD75B]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#5BD75B]">This week</div>}
                  </th>
                  <td className="whitespace-nowrap px-3 py-3">
                    {move == null || pct == null ? (
                      <span className="text-[#52525b]">{NA}</span>
                    ) : (
                      <>
                        <div>
                          {fmtPx(w.monOpen)} <span className="text-[#52525b]">→</span> {fmtPx(w.friClose)}
                        </div>
                        <div className="text-[11px] font-semibold" style={{ color: tone(move) }}>
                          {signed(move)} · {signed(pct)}%
                        </div>
                      </>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <LevelCell pair={w.callFrom != null && w.callTo != null ? { open: w.callFrom, close: w.callTo } : null} />
                  </td>
                  <td className="px-3 py-3">
                    <LevelCell pair={w.putFrom != null && w.putTo != null ? { open: w.putFrom, close: w.putTo } : null} />
                  </td>
                  <td className="px-3 py-3">
                    <LevelCell pair={w.hvlFrom != null && w.hvlTo != null ? { open: w.hvlFrom, close: w.hvlTo } : null} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-[#d4d4d8]">{w.weeklyEm != null ? `±${fmtPx(w.weeklyEm)}` : NA}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-[#d4d4d8]">
                    {w.weekLow != null && w.weekHigh != null ? (
                      <>
                        <div>
                          {fmtPx(w.weekLow)} – {fmtPx(w.weekHigh)}
                        </div>
                        {w.realizedUp != null && w.realizedDn != null && (
                          <div className="text-[11px] text-[#a1a1aa]">
                            {signed(w.realizedUp)} / {signed(w.realizedDn)}
                          </div>
                        )}
                      </>
                    ) : (
                      NA
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${pillClass(result.kind)}`}>{result.label}</span>
                    <div className="mt-1 text-[11px] text-[#a1a1aa]">{w.dailyWithEm ? `${w.dailyKept}/${w.dailyWithEm} daily EM kept` : "No daily EM archive"}</div>
                  </td>
                  <td className="px-3 py-3 pr-5">
                    {w.archivedDays === 0 ? (
                      <span className="text-[12px] text-[#71717a]">{w.tradingDays ? "No wall archive" : NA}</span>
                    ) : (
                      <div className="flex flex-col gap-1 text-[12px]">
                        <HoldCount name="CW" held={w.callHeld} breached={w.callBreached} />
                        <HoldCount name="PW" held={w.putHeld} breached={w.putBreached} />
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function HoldCount({ name, held, breached }: { name: string; held: number; breached: number }) {
  const tested = held + breached;
  if (!tested) return <div className="text-[#71717a]">{name} not tested</div>;
  return (
    <div>
      <span className="text-[#a1a1aa]">{name} </span>
      {held > 0 && <span className="font-semibold text-[#5BD75B]">{held} held</span>}
      {held > 0 && breached > 0 && <span className="text-[#52525b]"> · </span>}
      {breached > 0 && <span className="font-semibold text-[#EF4444]">{breached} breached</span>}
    </div>
  );
}

function RateCard({
  label,
  held,
  total,
  bar,
  caption,
  empty,
}: {
  label: string;
  held: number;
  total: number;
  bar: string;
  caption: string;
  empty: string;
}) {
  const pct = total > 0 ? Math.round((held / total) * 100) : null;
  return (
    <article className="rounded-2xl border border-[#1f1f23] bg-[#101013] px-4 py-4 sm:px-5">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#8b8b93]">{label}</div>
      <div className="mt-2 font-mono text-[30px] font-bold tabular-nums leading-none tracking-[-0.03em] text-white">{pct == null ? NA : `${pct}%`}</div>
      <div className="mt-1 font-mono text-[13px] tabular-nums text-[#a1a1aa]">{total > 0 ? `${held} of ${total}` : empty}</div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#1c1c20]">
        <div className="h-full rounded-full" style={{ width: `${pct ?? 0}%`, background: bar }} />
      </div>
      <div className="mt-2 text-[11px] text-[#71717a]">{caption}</div>
    </article>
  );
}

function RateRow({ weeks }: { weeks: WeekBlock[] }) {
  const callHeld = weeks.reduce((s, w) => s + w.callHeld, 0);
  const callT = weeks.reduce((s, w) => s + w.callHeld + w.callBreached, 0);
  const putHeld = weeks.reduce((s, w) => s + w.putHeld, 0);
  const putT = weeks.reduce((s, w) => s + w.putHeld + w.putBreached, 0);
  const dailyIn = weeks.reduce((s, w) => s + w.dailyKept, 0);
  const dailyN = weeks.reduce((s, w) => s + w.dailyWithEm, 0);
  const weeksIn = weeks.filter((w) => w.insideWeekly === true).length;
  const weeksN = weeks.filter((w) => w.insideWeekly != null).length;
  const n = weeks.length;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <RateCard label="Call wall hold rate" held={callHeld} total={callT} bar={CALL} caption={`tests over ${n} weeks`} empty="No tests yet" />
      <RateCard label="Put wall hold rate" held={putHeld} total={putT} bar={PUT} caption={`tests over ${n} weeks`} empty="No tests yet" />
      <RateCard label="Daily EM containment" held={dailyIn} total={dailyN} bar="#34d399" caption="trading days inside the daily EM" empty="No expected-move archive" />
      <RateCard label="Weekly EM containment" held={weeksIn} total={weeksN} bar="#a78bfa" caption="weeks inside the weekly EM" empty="No expected-move archive" />
    </div>
  );
}

export function LastWeekPanel({ view, symbol }: { view: HistoryView; symbol: string }) {
  const week = view.weeks[0];
  if (!week) return null;
  return (
    <div className="flex flex-col gap-4">
      <Note text={view.note} />
      <KpiRow weeks={[week]} mode="week" />
      <div className="grid gap-3 lg:grid-cols-2">
        <EmCard week={week} />
        <HitCard week={week} />
      </div>
      <EvolutionChart weeks={[week]} symbol={symbol} title="Daily wall evolution" />
      <DayTable week={week} />
      <Footnote />
    </div>
  );
}

export function MonthPanel({ view, symbol }: { view: HistoryView; symbol: string }) {
  return (
    <div className="flex flex-col gap-4">
      <Note text={view.note} />
      <KpiRow weeks={view.weeks} mode="month" />
      <EvolutionChart weeks={view.weeks} symbol={symbol} title="Four-week wall band" />
      <WeekTable weeks={view.weeks} />
      <Footnote />
      <RateRow weeks={view.weeks} />
    </div>
  );
}
