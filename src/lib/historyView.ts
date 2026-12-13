// Wall History view model for Last Week and 1 Month (and the this-week summary).
// Pure: no storage, no network. Price comes from daily bars; walls come from saved
// daily snapshots. A traded day with a bar and no snapshot is left blank — never estimated.
import { closeOf, mondayOf, type RecordMap } from "./closeWeek";
import type { DailyBar } from "./dailyBars";
import type { WallHistory } from "./wallHistory";

export type RangeId = "this_week" | "last_week" | "1m";
export type Hit = "held" | "breached" | "not_tested";
export type DayStatus = "traded" | "closed" | "upcoming";

export const TOUCH_PCT = 0.0025; // price must come within 0.25% of the 7 AM wall to count as a test
export const ARCHIVE_NOTE =
  "Wall history accumulates daily from when archiving went live. A session with a price bar but no saved snapshot shows the price only — wall levels stay blank and are never estimated.";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SQRT5 = Math.sqrt(5);

export function parseRange(v: string | null | undefined): RangeId {
  if (v === "last_week" || v === "1m" || v === "this_week") return v;
  return "this_week";
}

const addDays = (date: string, days: number) => {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const dow = (date: string) => new Date(date + "T00:00:00Z").getUTCDay();

// Sat/Sun roll back to Friday so "this week" on a weekend is the week that just traded.
export function sessionDate(today: string): string {
  const d = dow(today);
  if (d === 6) return addDays(today, -1);
  if (d === 0) return addDays(today, -2);
  return today;
}

export function rangeMondays(today: string, range: RangeId): string[] {
  const mon = mondayOf(sessionDate(today));
  if (range === "last_week") return [addDays(mon, -7)];
  if (range === "1m") return [3, 2, 1, 0].map((i) => addDays(mon, -7 * i));
  return [mon];
}

export function rangeSpan(mondays: string[]): { from: string; to: string } {
  return { from: mondays[0], to: addDays(mondays[mondays.length - 1], 4) };
}

export function prettyRange(from: string, to: string): string {
  if (!from || !to) return "";
  const a = new Date(from + "T00:00:00Z");
  const b = new Date(to + "T00:00:00Z");
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return "";
  const ml = (d: Date) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  return `${ml(a)} – ${ml(b)}`;
}

export function weekdayShort(date: string): string {
  return new Date(date + "T00:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}

export type LevelPair = { open: number; close: number };

export type DayRow = {
  date: string;
  weekday: string;
  status: DayStatus;
  archived: boolean;
  bar: DailyBar | null;
  call: LevelPair | null;
  put: LevelPair | null;
  hvl: LevelPair | null;
  dailyEm: number | null;
  priorClose: number | null;
  change: number | null;
  changePct: number | null;
  maxExcursion: number | null;
  excursionPct: number | null;
  insideEm: boolean | null;
  callHit: Hit | null;
  putHit: Hit | null;
};

export type WeekBlock = {
  index: number;
  monday: string;
  friday: string;
  label: string;
  isCurrent: boolean;
  days: DayRow[];
  tradingDays: number;
  archivedDays: number;
  monOpen: number | null;
  friClose: number | null;
  priceFromDate: string | null;
  priceToDate: string | null;
  callFrom: number | null;
  callTo: number | null;
  callFromDate: string | null;
  callToDate: string | null;
  putFrom: number | null;
  putTo: number | null;
  putFromDate: string | null;
  putToDate: string | null;
  hvlFrom: number | null;
  hvlTo: number | null;
  hvlFromDate: string | null;
  hvlToDate: string | null;
  weeklyEm: number | null;
  weeklyCenter: number | null;
  weekHigh: number | null;
  weekLow: number | null;
  realizedUp: number | null;
  realizedDn: number | null;
  insideWeekly: boolean | null;
  exceeded: "high" | "low" | "both" | null;
  dailyKept: number;
  dailyWithEm: number;
  callHeld: number;
  callBreached: number;
  putHeld: number;
  putBreached: number;
};

export type HistoryView = {
  v: 1;
  symbol: string;
  range: RangeId;
  from: string;
  to: string;
  asOf: string;
  label: string;
  weeks: WeekBlock[];
  lastClose: number | null;
  archiveGaps: number;
  note: string | null;
};

export function callHit(wall: number, high: number, close: number): Hit {
  if (![wall, high, close].every((n) => Number.isFinite(n) && n > 0)) return "not_tested";
  if (close > wall) return "breached";
  if (high >= wall * (1 - TOUCH_PCT)) return "held";
  return "not_tested";
}

export function putHit(wall: number, low: number, close: number): Hit {
  if (![wall, low, close].every((n) => Number.isFinite(n) && n > 0)) return "not_tested";
  if (close < wall) return "breached";
  if (low <= wall * (1 + TOUCH_PCT)) return "held";
  return "not_tested";
}

function levelSide(rec: WallHistory, key: "callWall" | "putWall" | "hvl"): LevelPair | null {
  if (rec.anchored === false) return null;
  const open = rec.open?.[key];
  if (typeof open !== "number" || !(open > 0)) return null;
  const c = closeOf(rec, key);
  const close = c && typeof c.v === "number" && c.v > 0 ? c.v : open;
  return { open, close };
}

function finitePos(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

function priorBarClose(bars: DailyBar[], before: string): number | null {
  let last: number | null = null;
  for (const b of bars) {
    if (b.date < before) last = b.c;
    else break;
  }
  return last;
}

type Ends = { from: number | null; to: number | null; fromDate: string | null; toDate: string | null };

function levelEnds(days: DayRow[], pick: (d: DayRow) => LevelPair | null): Ends {
  let from: number | null = null;
  let to: number | null = null;
  let fromDate: string | null = null;
  let toDate: string | null = null;
  for (const d of days) {
    const lv = pick(d);
    if (!lv) continue;
    if (from === null) {
      from = lv.open;
      fromDate = d.date;
    }
    to = lv.close;
    toDate = d.date;
  }
  return { from, to, fromDate, toDate };
}

function buildWeek(
  index: number,
  monday: string,
  session: string,
  currentMonday: string,
  records: RecordMap,
  barsByDate: Map<string, DailyBar>,
  allBars: DailyBar[],
  anyBarInRange: boolean
): WeekBlock {
  const friday = addDays(monday, 4);
  const dates = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
  const centerGuess = priorBarClose(allBars, monday);
  let callHeld = 0;
  let callBreached = 0;
  let putHeld = 0;
  let putBreached = 0;
  let dailyKept = 0;
  let dailyWithEm = 0;
  let archivedDays = 0;
  let tradingDays = 0;

  const days: DayRow[] = dates.map((date) => {
    const bar = barsByDate.get(date) ?? null;
    const rec = records[date] ?? null;
    const upcoming = date > session;
    const status: DayStatus = upcoming ? "upcoming" : !bar && anyBarInRange ? "closed" : "traded";
    const call = rec ? levelSide(rec, "callWall") : null;
    const put = rec ? levelSide(rec, "putWall") : null;
    const hvl = rec ? levelSide(rec, "hvl") : null;
    const archived = !!(rec && rec.anchored !== false && (call || put || hvl || finitePos(rec.dailyMove)));
    if (status === "traded" && bar) tradingDays += 1;
    if (status === "traded" && archived) archivedDays += 1;

    const prevBar = priorBarClose(allBars, date);
    const storedPrev = rec ? finitePos(rec.prevClose) : null;
    const storedEm = rec ? finitePos(rec.dailyMove) : null;
    const priorClose = storedPrev ?? (storedEm ? prevBar : null);
    const dailyEm = storedEm && priorClose ? storedEm : null;

    let change: number | null = null;
    let changePct: number | null = null;
    let maxExcursion: number | null = null;
    let excursionPct: number | null = null;
    let insideEm: boolean | null = null;
    let cHit: Hit | null = null;
    let pHit: Hit | null = null;

    if (bar && status === "traded") {
      change = bar.c - bar.o;
      changePct = bar.o > 0 ? (change / bar.o) * 100 : null;
      if (call) {
        cHit = callHit(call.open, bar.h, bar.c);
        if (cHit === "held") callHeld += 1;
        else if (cHit === "breached") callBreached += 1;
      }
      if (put) {
        pHit = putHit(put.open, bar.l, bar.c);
        if (pHit === "held") putHeld += 1;
        else if (pHit === "breached") putBreached += 1;
      }
      if (dailyEm && priorClose) {
        const up = bar.h - priorClose;
        const dn = bar.l - priorClose;
        maxExcursion = Math.max(Math.abs(up), Math.abs(dn));
        excursionPct = (maxExcursion / dailyEm) * 100;
        insideEm = bar.h <= priorClose + dailyEm && bar.l >= priorClose - dailyEm;
        dailyWithEm += 1;
        if (insideEm) dailyKept += 1;
      }
    }

    return {
      date,
      weekday: weekdayShort(date).slice(0, 3),
      status,
      archived: status === "traded" && archived,
      bar: status === "upcoming" ? null : bar,
      call: status === "traded" ? call : null,
      put: status === "traded" ? put : null,
      hvl: status === "traded" ? hvl : null,
      dailyEm: status === "traded" ? dailyEm : null,
      priorClose: status === "traded" ? priorClose : null,
      change,
      changePct,
      maxExcursion,
      excursionPct,
      insideEm,
      callHit: cHit,
      putHit: pHit,
    };
  });

  const traded = days.filter((d) => d.status === "traded" && d.bar);
  const monOpen = traded[0]?.bar?.o ?? null;
  const friClose = traded[traded.length - 1]?.bar?.c ?? null;
  const priceFromDate = traded[0]?.date ?? null;
  const priceToDate = traded[traded.length - 1]?.date ?? null;
  const callE = levelEnds(days, (d) => d.call);
  const putE = levelEnds(days, (d) => d.put);
  const hvlE = levelEnds(days, (d) => d.hvl);

  const highs = traded.map((d) => d.bar!.h);
  const lows = traded.map((d) => d.bar!.l);
  const weekHigh = highs.length ? Math.max(...highs) : null;
  const weekLow = lows.length ? Math.min(...lows) : null;
  const weeklyCenter = centerGuess;
  // Weekly EM is the first trading day's daily expected move × √5, centred on the prior Friday close.
  // A later day's move is not substituted — that would invent a band the week didn't open with.
  const firstTraded = traded[0];
  const weeklyEm = firstTraded?.dailyEm != null && weeklyCenter != null ? firstTraded.dailyEm * SQRT5 : null;
  let insideWeekly: boolean | null = null;
  let exceeded: WeekBlock["exceeded"] = null;
  let realizedUp: number | null = null;
  let realizedDn: number | null = null;
  if (weeklyEm != null && weeklyCenter != null && weekHigh != null && weekLow != null) {
    realizedUp = weekHigh - weeklyCenter;
    realizedDn = weekLow - weeklyCenter;
    const overHigh = weekHigh > weeklyCenter + weeklyEm;
    const overLow = weekLow < weeklyCenter - weeklyEm;
    insideWeekly = !overHigh && !overLow;
    exceeded = overHigh && overLow ? "both" : overHigh ? "high" : overLow ? "low" : null;
  }

  return {
    index,
    monday,
    friday,
    label: prettyRange(monday, friday),
    isCurrent: monday === currentMonday,
    days,
    tradingDays,
    archivedDays,
    monOpen,
    friClose,
    priceFromDate,
    priceToDate,
    callFrom: callE.from,
    callTo: callE.to,
    callFromDate: callE.fromDate,
    callToDate: callE.toDate,
    putFrom: putE.from,
    putTo: putE.to,
    putFromDate: putE.fromDate,
    putToDate: putE.toDate,
    hvlFrom: hvlE.from,
    hvlTo: hvlE.to,
    hvlFromDate: hvlE.fromDate,
    hvlToDate: hvlE.toDate,
    weeklyEm,
    weeklyCenter,
    weekHigh,
    weekLow,
    realizedUp,
    realizedDn,
    insideWeekly,
    exceeded,
    dailyKept,
    dailyWithEm,
    callHeld,
    callBreached,
    putHeld,
    putBreached,
  };
}

export function buildHistoryView(input: {
  symbol: string;
  range: RangeId;
  today: string;
  records: RecordMap;
  bars: DailyBar[];
}): HistoryView {
  const symbol = String(input.symbol || "").trim().toUpperCase();
  const range = input.range;
  const today = input.today;
  const session = sessionDate(today);
  const currentMonday = mondayOf(session);
  const mondays = rangeMondays(today, range);
  const span = rangeSpan(mondays);
  const bars = [...(input.bars || [])].filter((b) => b && b.date && b.o > 0 && b.h > 0 && b.l > 0 && b.c > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
  const barsByDate = new Map(bars.map((b) => [b.date, b]));
  const inRange = (d: string) => d >= span.from && d <= span.to && d <= session;
  const anyBarInRange = bars.some((b) => inRange(b.date));
  const weeks = mondays.map((monday, i) => buildWeek(i + 1, monday, session, currentMonday, input.records || {}, barsByDate, bars, anyBarInRange));

  let archiveGaps = 0;
  let archivedDays = 0;
  let lastClose: number | null = null;
  for (const w of weeks) {
    archivedDays += w.archivedDays;
    for (const d of w.days) {
      if (d.status === "traded" && d.bar && !d.archived) archiveGaps += 1;
      if (d.bar) lastClose = d.bar.c;
    }
  }

  let note: string | null = null;
  if (!anyBarInRange && archivedDays === 0) {
    note = "No saved wall snapshots or daily price bars for this range yet. " + ARCHIVE_NOTE;
  } else if (archiveGaps > 0) {
    note = ARCHIVE_NOTE;
  } else if (!anyBarInRange) {
    note = "Daily price bars are unavailable, so the OHLC marks can't be drawn. Wall levels below are from saved snapshots only.";
  }

  return {
    v: 1,
    symbol,
    range,
    from: span.from,
    to: span.to,
    asOf: today,
    label: prettyRange(span.from, span.to),
    weeks,
    lastClose,
    archiveGaps,
    note,
  };
}
