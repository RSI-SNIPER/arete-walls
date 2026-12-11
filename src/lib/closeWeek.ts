// "Move from the close" and "This Week" summaries, built from the daily history records
// (Redis walls:{SYM}:{YYYY-MM-DD}). Pure functions: no storage, no network. Computed on the server in
// serverHistory.ts from the same single MGET that loads the history, and sent along with /api/walls.
//
// Definitions
//  - Close value of a level on a day = the value it had at 4:00 PM ET, rebuilt from that day's record
//    (last change logged at or before 4:00 PM ET; else the value the first after-close change moved away from;
//    else the day's baseline). Using 4:00 PM, not "last reading of the evening", keeps the after-4 PM expiration
//    roll of the short-dated levels from being mistaken for the close.
//  - Previous close = close value from the most recent earlier day that has a record (weekends and holidays have
//    none, so it walks back up to MAX_CLOSE_LOOKBACK_DAYS calendar days).
//  - Major move = at least WEEK_MIN_PCT (0.5%) of spot, the same idea as FLIP_LOG_MIN_PCT.
//  - "Week chart" data: for the call wall, put wall, gamma flip and Net GEX +/-, the step series Mon..now
//    (time-stamped points) and the list of moves, rebuilt from the daily records. Price bars are added by the
//    API route (weekBars.ts); the records only store levels.
import {
  NET_GEX_DEFS,
  WALL_DEFS,
  etDateOf,
  etMinutesOf,
  type LevelKey,
  type WallHistory,
} from "./wallHistory";

export const WEEK_MIN_PCT = 0.005; // a level must move (or net-move) at least 0.5% of spot to count as "major"
export const MAX_CLOSE_LOOKBACK_DAYS = 7;
const CLOSE_MINUTES_ET = 16 * 60;

const ALL_DEFS: { key: LevelKey; label: string }[] = [...WALL_DEFS, ...NET_GEX_DEFS];
const NET_KEYS = new Set<string>(NET_GEX_DEFS.map((d) => d.key));

type Change = { key: string; from: number; to: number; at: string; fromExp?: string; toExp?: string };
type AnyTrack = {
  anchored?: boolean;
  open: Partial<Record<string, number>>;
  openAt: Partial<Record<string, string>>;
  openExp: Partial<Record<string, string>>;
  last: Partial<Record<string, number>>;
  lastExp: Partial<Record<string, string>>;
  changes: Change[];
  logged?: Partial<Record<string, number>>;
};

const trackOf = (rec: WallHistory, key: LevelKey): AnyTrack | undefined =>
  (NET_KEYS.has(key) ? rec.netGex : rec) as unknown as AnyTrack | undefined;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const shiftDate = (date: string, days: number) => {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return ymd(d);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
export const mondayOf = (date: string) => {
  const dow = new Date(date + "T00:00:00Z").getUTCDay(); // 0 = Sunday
  return shiftDate(date, -((dow + 6) % 7));
};

export type CloseValue = { v: number; exp?: string };

// Value of one level at 4:00 PM ET of the record's day (undefined if the record has no baseline for it).
export function closeOf(rec: WallHistory, key: LevelKey): CloseValue | undefined {
  const t = trackOf(rec, key);
  if (!t || !(t.anchored ?? rec.anchored)) return undefined;
  const mine = (t.changes || []).filter((c) => c.key === key);
  const isAfter = (at: string) => {
    const d = etDateOf(at);
    return d > rec.date || (d === rec.date && etMinutesOf(at) >= CLOSE_MINUTES_ET);
  };
  const before = mine.filter((c) => !isAfter(c.at));
  if (before.length) {
    const c = before[before.length - 1];
    return { v: c.to, exp: c.toExp };
  }
  const after = mine.filter((c) => isAfter(c.at));
  if (after.length) return { v: after[0].from, exp: after[0].fromExp ?? t.openExp[key] };
  const v = t.open[key] ?? t.last[key];
  return v === undefined ? undefined : { v, exp: t.openExp[key] ?? t.lastExp[key] };
}

const isWeekday = (date: string) => {
  const d = new Date(date + "T00:00:00Z").getUTCDay();
  return d !== 0 && d !== 6;
};

export type RecordMap = Record<string, WallHistory | null | undefined>; // ET date -> record

// Records usable as a close reference, oldest first, up to and including `uptoDate`.
function sortedDates(records: RecordMap, uptoDate: string): string[] {
  return Object.keys(records)
    .filter((d) => d <= uptoDate && records[d] && isWeekday(d) && records[d]!.anchored)
    .sort();
}

export type CloseRef = {
  date: string; // ET date of the previous session whose close is used
  levels: Partial<Record<LevelKey, CloseValue>>;
};

function previousDate(dates: string[], date: string): string | undefined {
  for (let i = dates.length - 1; i >= 0; i--) {
    if (dates[i] < date) return daysBetween(dates[i], date) <= MAX_CLOSE_LOOKBACK_DAYS ? dates[i] : undefined;
  }
  return undefined;
}


// ---------------------------------------------------------------------------
// Week chart (call wall, put wall, gamma flip, Net GEX + / -)
// Times are sent as [ET date, ET minutes since midnight]; the chart's day axis runs 7:00 AM - 4:00 PM ET.
// ---------------------------------------------------------------------------
export const FLAP_MINUTES = 20; // A->B->A within this many minutes is treated as a flicker and hidden
export const DAY_START_MIN = 7 * 60;
export const DAY_END_MIN = 16 * 60;

export type ChartKey = "callWall" | "putWall" | "gammaFlip" | "netGexPos" | "netGexNeg";
export const CHART_KEYS: ChartKey[] = ["callWall", "putWall", "gammaFlip", "netGexPos", "netGexNeg"];
export type ChartPt = [string, number, number]; // [ET date, ET minutes, value]
export type ChartMove = {
  d: string; // ET date
  m: number; // ET minutes
  from: number;
  to: number;
  delta: number;
  kind: "intraday" | "overnight"; // overnight = previous close -> this day's baseline
  major: boolean; // |delta| >= 0.5% of spot
};
export type ChartLevel = {
  key: ChartKey;
  label: string;
  start: number; // baseline on the first day of the week that has one
  startDate: string;
  pts: ChartPt[]; // step points, oldest first (value holds until the next point)
  moves: ChartMove[];
};
export type WeekChart = {
  monday: string;
  firstDay: string;
  spot: number;
  minPct: number;
  threshold: number; // points = minPct * spot
  now: [string, number]; // right edge of the drawn data: [ET date, ET minutes]
  levels: Partial<Record<ChartKey, ChartLevel>>;
  // added by the API route (not by buildCloseWeek):
  bars?: [number, number][]; // [epoch seconds, price], 15-minute regular-session bars
  barsSource?: string;
};
export type CloseWeek = {
  v: 1;
  date: string; // ET date of the record being shown
  close: CloseRef | null;
  chart: WeekChart | null;
};

const clampMin = (m: number) => Math.min(DAY_END_MIN, Math.max(DAY_START_MIN, m));

// `records`: every record loaded (any days); `h`: the record being shown (replaces records[h.date]).
// `nowIso` is for tests only.
export function buildCloseWeek(records: RecordMap, h: WallHistory, spot?: number, nowIso?: string): CloseWeek {
  const recs: RecordMap = { ...records, [h.date]: h };
  const dates = sortedDates(recs, h.date);
  const out: CloseWeek = { v: 1, date: h.date, close: null, chart: null };
  if (!h.anchored || !dates.includes(h.date)) return out;

  // ---- close reference for the record being shown
  const prevDate = previousDate(dates, h.date);
  if (prevDate) {
    const prev = recs[prevDate]!;
    const levels: CloseRef["levels"] = {};
    for (const { key } of ALL_DEFS) {
      if (trackOf(h, key)?.open[key] === undefined) continue;
      const c = closeOf(prev, key);
      if (c) levels[key] = c;
    }
    if (Object.keys(levels).length) out.close = { date: prevDate, levels };
  }

  // ---- week chart
  if (!(spot && spot > 0)) return out;
  const monday = mondayOf(h.date);
  const weekDates = dates.filter((d) => d >= monday);
  if (!weekDates.length) return out;
  const threshold = WEEK_MIN_PCT * spot;
  const levels: WeekChart["levels"] = {};

  for (const key of CHART_KEYS) {
    const label = ALL_DEFS.find((x) => x.key === key)?.label || key;
    type Ev = { d: string; m: number; from: number; to: number; kind: ChartMove["kind"] };
    const events: Ev[] = [];
    let first: ChartPt | undefined;
    let cur: number | undefined;
    let start: { v: number; d: string } | undefined;

    for (const d of weekDates) {
      const rec = recs[d]!;
      const t = trackOf(rec, key);
      const open = t?.open[key];
      if (!t || open === undefined) continue;
      const openAt = t.openAt[key];
      const om = openAt && etDateOf(openAt) === d ? clampMin(etMinutesOf(openAt)) : DAY_START_MIN;
      if (!start) start = { v: open, d };
      const pd = previousDate(dates, d);
      const pc = pd ? closeOf(recs[pd]!, key) : undefined;
      if (cur === undefined) {
        if (pc) {
          first = [d, DAY_START_MIN, pc.v]; // line starts at the previous close
          cur = pc.v;
        } else {
          first = [d, om, open];
          cur = open;
        }
      }
      if (cur !== open) {
        // overnight: previous close (4:00 PM value) -> this day's baseline
        events.push({ d, m: om, from: pc ? pc.v : cur, to: open, kind: "overnight" });
        cur = open;
      }
      // in-session changes only; after-4PM changes fold into the next day's overnight move
      for (const c of (t.changes || []).filter((x) => x.key === key)) {
        if (etDateOf(c.at) !== d || etMinutesOf(c.at) >= DAY_END_MIN || c.from === c.to) continue;
        events.push({ d, m: clampMin(etMinutesOf(c.at)), from: cur ?? c.from, to: c.to, kind: "intraday" });
        cur = c.to;
      }
    }
    // Flaps: a move that is undone within FLAP_MINUTES (A -> B, then B -> A) is dropped, both halves, so a level
    // flickering between two strikes does not fill the chart with rings.
    const kept: Ev[] = [];
    for (const e of events) {
      const top = kept[kept.length - 1];
      if (top && top.kind === "intraday" && e.kind === "intraday" && top.d === e.d && top.to === e.from && top.from === e.to && e.m - top.m <= FLAP_MINUTES) kept.pop();
      else kept.push(e);
    }
    const pts: ChartPt[] = first ? [first, ...kept.map((e): ChartPt => [e.d, e.m, e.to])] : [];
    const moves: ChartMove[] = kept.map((e) => ({
      d: e.d, m: e.m, from: e.from, to: e.to, delta: e.to - e.from, kind: e.kind, major: Math.abs(e.to - e.from) >= threshold - 1e-9,
    }));
    if (!start || !pts.length) continue;
    levels[key] = { key, label, start: start.v, startDate: start.d, pts, moves };
  }
  if (!Object.keys(levels).length) return out;

  const nowI = nowIso || new Date().toISOString();
  const nowD = etDateOf(nowI);
  const now: WeekChart["now"] = nowD === h.date ? [h.date, clampMin(etMinutesOf(nowI))] : [h.date, DAY_END_MIN];
  out.chart = { monday, firstDay: weekDates[0], spot, minPct: WEEK_MIN_PCT, threshold, now, levels };
  return out;
}
