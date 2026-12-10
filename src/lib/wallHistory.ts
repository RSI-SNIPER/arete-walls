// "Wall moved" tracking, client-side (localStorage), keyed by symbol + ET trading date.
// Stores the first reading of the ET day ("open") and every later change of each wall.
// A new ET date = a new key, so it resets each day. Old days are pruned.
// Upgrade path: a durable server-side store (e.g. Upstash Redis) so every member sees the same history.

export type WallKey = "callWall" | "putWall" | "shortCallWall" | "shortPutWall" | "gammaLevel" | "hvl" | "maxPain";

export const WALL_DEFS: { key: WallKey; label: string }[] = [
  { key: "callWall", label: "Call Wall" },
  { key: "putWall", label: "Put Wall" },
  { key: "shortCallWall", label: "ST Call Wall" },
  { key: "shortPutWall", label: "ST Put Wall" },
  { key: "gammaLevel", label: "Gamma Level" },
  { key: "maxPain", label: "Max Pain" },
  { key: "hvl", label: "HVL" },
];

export type WallChange = {
  key: WallKey;
  from: number;
  to: number;
  at: string; // ISO time the new value was first seen
  fromExp?: string; // shortest expiration at the old value (short-dated walls)
  toExp?: string;
};

export type WallHistory = {
  v: 1;
  symbol: string;
  date: string; // ET trading date YYYY-MM-DD
  anchored?: boolean; // true once the 7:00 AM ET anchor has been taken
  open: Partial<Record<WallKey, number>>; // anchor = first reading at/after 7:00 AM ET
  openAt: Partial<Record<WallKey, string>>;
  openExp: Partial<Record<WallKey, string>>;
  last: Partial<Record<WallKey, number>>; // latest value seen
  lastExp: Partial<Record<WallKey, string>>;
  changes: WallChange[]; // oldest first
};

const PREFIX = "arete-wall-history:";
const MAX_CHANGES = 300;
// Walls tied to the shortest expiration: when that expiration rolls (e.g. after 4pm ET),
// a different strike is expected, so it's logged but not shown as "moved".
const SHORT_DATED: WallKey[] = ["shortCallWall", "shortPutWall", "gammaLevel", "maxPain"];

export function etDateOf(iso: string | number | Date): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
}

// "11:20 AM" (ET)
export function fmtETShort(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export function fmtStrike(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
}

const toNum = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v === "string" && v.trim() !== "" && v !== "N/A") {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function wallsFromPayload(p: any): { values: Partial<Record<WallKey, number>>; exp: string } {
  const values: Partial<Record<WallKey, number>> = {};
  const src: Record<WallKey, unknown> = {
    callWall: p?.callWall,
    putWall: p?.putWall,
    shortCallWall: p?.shortCallWall,
    shortPutWall: p?.shortPutWall,
    gammaLevel: p?.odteWall,
    hvl: p?.hvl,
    maxPain: p?.maxPain,
  };
  for (const k of Object.keys(src) as WallKey[]) {
    const n = toNum(src[k]);
    if (n !== null) values[k] = n;
  }
  const exp = typeof p?.shortestExp === "string" && p.shortestExp !== "N/A" ? p.shortestExp : "";
  return { values, exp };
}

// ---------------------------------------------------------------------------
// Storage: ONE localStorage item per ticker holding the current ET day's record.
// The anchor ("baseline") is the first reading taken at or after 7:00 AM ET on that
// trading day. Before 7:00 AM ET no anchor is set; it is set by the first reading at/after 7:00 AM ET
// (e.g. a 15s auto-refresh). A record from an earlier ET date is replaced once a new
// at/after-7:00 AM ET reading arrives. Tags and the log compare against the anchor.
// ---------------------------------------------------------------------------

export const ANCHOR_MINUTES_ET = 7 * 60; // 7:00 AM ET
const OLD_PREFIX = "arete-wall-history:"; // earlier per-day keys (migrated on read)
const LAST_SYMBOL_KEY = "arete-walls-last-symbol";

export function etMinutesOf(iso: string | number | Date): number {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return -1;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parseInt(parts.find((p) => p.type === t)?.value || "0", 10);
  return get("hour") * 60 + get("minute");
}

const dayKey = (symbol: string) => `${PREFIX}${symbol}`;
const normSymbol = (s: string) => String(s || "").trim().toUpperCase();

// Returns { history, storedDate } where storedDate is the ET date of whatever is stored.
function readStored(symbol: string): { h: WallHistory | null; storedDate: string } {
  try {
    let raw = localStorage.getItem(dayKey(symbol));
    if (!raw) {
      // migrate the newest old-format key (arete-wall-history:SYM:YYYY-MM-DD), if any
      let bestKey = "";
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(`${OLD_PREFIX}${symbol}:`) && k > bestKey) bestKey = k;
      }
      if (bestKey) raw = localStorage.getItem(bestKey);
    }
    if (!raw) return { h: null, storedDate: "" };
    const h = JSON.parse(raw) as WallHistory;
    if (!h || typeof h !== "object" || normSymbol(h.symbol) !== symbol) return { h: null, storedDate: "" };
    h.v = 1;
    h.symbol = symbol;
    h.open ||= {};
    h.openAt ||= {};
    h.openExp ||= {};
    h.last ||= {};
    h.lastExp ||= {};
    h.changes ||= [];
    if (h.anchored === undefined) h.anchored = Object.keys(h.open).length > 0; // old records were anchored
    return { h, storedDate: h.date || "" };
  } catch {
    return { h: null, storedDate: "" };
  }
}

function writeStored(symbol: string, h: WallHistory) {
  try {
    localStorage.setItem(dayKey(symbol), JSON.stringify(h));
    // drop old-format per-day keys for this ticker
    const drop: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`${OLD_PREFIX}${symbol}:`)) drop.push(k);
    }
    drop.forEach((k) => localStorage.removeItem(k));
  } catch {
    // storage full / blocked: in-memory history is still returned
  }
}

const emptyHistory = (symbol: string, date: string): WallHistory => ({
  v: 1,
  symbol,
  date,
  anchored: false,
  open: {},
  openAt: {},
  openExp: {},
  last: {},
  lastExp: {},
  changes: [],
});

// Today's stored history for a ticker (null if nothing stored for today).
export function loadTodayHistory(symbolRaw: string, nowIso?: string): WallHistory | null {
  const symbol = normSymbol(symbolRaw);
  const today = etDateOf(nowIso || Date.now());
  const { h, storedDate } = readStored(symbol);
  return h && storedDate === today ? h : null;
}

// Pure core of the anchor/log logic (no storage). `stored` is the newest record we have for this
// ticker (any ET date). Returns the record to show/keep and whether it should be written
// (write=false: nothing changes, e.g. weekend data, pre-7:00 AM ET hold, or a newer stored day).
// Used by both the browser (localStorage) and the server (Redis).
export function applyReading(
  stored: WallHistory | null,
  symbolRaw: string,
  asOf: string,
  values: Partial<Record<WallKey, number>>,
  exp: string,
  nowIso: string
): { h: WallHistory | null; write: boolean } {
  const symbol = normSymbol(symbolRaw);
  const now = nowIso;
  const today = etDateOf(now); // ET calendar date right now (not the data timestamp)
  if (!symbol || !today) return { h: null, write: false };
  const storedDate = stored?.date || "";
  const asOfOk = asOf && !isNaN(new Date(asOf).getTime());
  const at = asOfOk ? new Date(asOf).toISOString() : new Date(now).toISOString();
  const afterOpen = etMinutesOf(now) >= ANCHOR_MINUTES_ET;

  // Weekend / market holiday: the data itself is from an earlier ET date -> leave storage alone.
  if (asOfOk && etDateOf(at) < today) return { h: stored, write: false };

  let h: WallHistory;
  if (stored && storedDate === today) {
    h = JSON.parse(JSON.stringify(stored)) as WallHistory;
  } else if (stored && storedDate > today) {
    return { h: stored, write: false }; // clock behind: never overwrite a newer day's record
  } else if (!afterOpen) {
    // New ET date, before 7:00 AM ET: keep the previous day's stored record untouched (no new anchor yet).
    return { h: stored, write: false };
  } else {
    h = emptyHistory(symbol, today); // new trading day, at/after 7:00 AM ET: start fresh
  }

  const hadAnchor = !!h.anchored;
  for (const { key } of WALL_DEFS) {
    const v = values[key];
    if (v === undefined) continue;

    if (!hadAnchor) {
      // Keep `last` current so changes can be tracked once the anchor exists,
      // but no anchor and no log entries before 7:00 AM ET.
      if (afterOpen) {
        h.open[key] = v;
        h.openAt[key] = at;
        if (exp) h.openExp[key] = exp;
      }
      h.last[key] = v;
      if (exp) h.lastExp[key] = exp;
      continue;
    }

    const prev = h.last[key];
    if (prev !== undefined && prev !== v) {
      const dup = h.changes.some((c) => c.key === key && c.from === prev && c.to === v && c.at === at);
      if (!dup) {
        h.changes.push({ key, from: prev, to: v, at, fromExp: h.lastExp[key], toExp: exp || undefined });
        if (h.changes.length > MAX_CHANGES) h.changes.splice(0, h.changes.length - MAX_CHANGES);
      }
    }
    if (h.open[key] === undefined) {
      // wall missing at anchor time: its first later value becomes its anchor
      h.open[key] = v;
      h.openAt[key] = at;
      if (exp) h.openExp[key] = exp;
    }
    h.last[key] = v;
    if (exp) h.lastExp[key] = exp;
  }
  if (!hadAnchor && afterOpen && Object.keys(h.open).length > 0) h.anchored = true;
  return { h, write: true };
}

// Fill defaults on a record that came from storage / the server.
export function normalizeHistory(raw: unknown, symbolRaw: string): WallHistory | null {
  try {
    const h = raw as WallHistory;
    const symbol = normSymbol(symbolRaw);
    if (!h || typeof h !== "object" || normSymbol(h.symbol) !== symbol) return null;
    h.v = 1;
    h.symbol = symbol;
    h.open ||= {};
    h.openAt ||= {};
    h.openExp ||= {};
    h.last ||= {};
    h.lastExp ||= {};
    h.changes ||= [];
    if (h.anchored === undefined) h.anchored = Object.keys(h.open).length > 0;
    return h;
  } catch {
    return null;
  }
}

// Record one reading (from /api/walls) into localStorage. `nowIso` is for tests only.
export function recordReading(
  symbolRaw: string,
  asOf: string,
  values: Partial<Record<WallKey, number>>,
  exp: string,
  nowIso?: string
): WallHistory | null {
  const symbol = normSymbol(symbolRaw);
  const now = nowIso || new Date().toISOString();
  if (!symbol) return null;
  const { h: stored } = readStored(symbol);
  const r = applyReading(stored, symbol, asOf, values, exp, now);
  if (r.write && r.h) writeStored(symbol, r.h);
  return r.h;
}

// Server copy of today's record: mirror it into localStorage so the browser fallback stays continuous
// if the server store becomes unavailable. Never overwrites a newer local day.
export function saveServerHistory(symbolRaw: string, serverH: WallHistory): WallHistory | null {
  const symbol = normSymbol(symbolRaw);
  const h = normalizeHistory(serverH, symbol);
  if (!h) return null;
  const { storedDate } = readStored(symbol);
  if (!storedDate || storedDate <= (h.date || "")) writeStored(symbol, h);
  return h;
}

// Whatever is stored for a ticker, regardless of ET date (used to keep showing the last session).
export function readAnyHistory(symbolRaw: string): WallHistory | null {
  return readStored(normSymbol(symbolRaw)).h;
}

// Last ticker looked up on the Walls page, so a reload restores it.
export function saveLastSymbol(symbol: string) {
  try {
    localStorage.setItem(LAST_SYMBOL_KEY, normSymbol(symbol));
  } catch {
    // ignore
  }
}
export function loadLastSymbol(): string {
  try {
    return normSymbol(localStorage.getItem(LAST_SYMBOL_KEY) || "");
  } catch {
    return "";
  }
}
export type MovedInfo = { open: number; movedAt: string; openAt: string };

// Tag info if this wall differs from its first reading of the day.
export function movedInfo(h: WallHistory | null, key: WallKey): MovedInfo | null {
  if (!h || h.anchored === false) return null;
  const open = h.open[key];
  const last = h.last[key];
  if (open === undefined || last === undefined || open === last) return null;
  const mine = h.changes.filter((c) => c.key === key);
  const latest = mine[mine.length - 1];
  if (!latest) return null;
  if (SHORT_DATED.includes(key) && h.openExp[key] && h.lastExp[key] && h.openExp[key] !== h.lastExp[key]) {
    return null; // expiration rolled; not a real move
  }
  return { open, movedAt: latest.at, openAt: h.openAt[key] || "" };
}

export type LogRow = WallChange & { label: string; rolled: boolean };

export function logRows(h: WallHistory | null): LogRow[] {
  if (!h) return [];
  const labels = Object.fromEntries(WALL_DEFS.map((d) => [d.key, d.label])) as Record<WallKey, string>;
  return h.changes
    .map((c) => ({
      ...c,
      label: labels[c.key],
      rolled: SHORT_DATED.includes(c.key) && !!c.fromExp && !!c.toExp && c.fromExp !== c.toExp,
    }))
    .reverse(); // newest first
}
