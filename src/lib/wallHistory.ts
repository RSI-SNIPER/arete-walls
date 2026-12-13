// "Wall moved" tracking, client-side (localStorage), keyed by symbol + ET trading date.
// Stores the first reading of the ET day ("open") and every later change of each wall.
// A new ET date = a new key, so it resets each day. Old days are pruned.
// Upgrade path: a durable server-side store (e.g. Upstash Redis) so every member sees the same history.

export type WallKey =
  | "callWall" | "putWall" | "shortCallWall" | "shortPutWall" | "gammaLevel" | "hvl" | "maxPain";

// Net GEX levels: tracked in their own sub-record (history.netGex) with their own log, never in the wall log.
export type NetGexKey =
  | "netGexPos" | "netGexNeg" | "gammaFlip" | "stNetGexPos" | "stNetGexNeg" | "stGammaFlip";
export type LevelKey = WallKey | NetGexKey;

export const WALL_DEFS: { key: WallKey; label: string }[] = [
  { key: "callWall", label: "Call Wall" },
  { key: "putWall", label: "Put Wall" },
  { key: "shortCallWall", label: "ST Call Wall" },
  { key: "shortPutWall", label: "ST Put Wall" },
  { key: "gammaLevel", label: "Gamma Level" },
  { key: "maxPain", label: "Max Pain" },
  { key: "hvl", label: "HVL" },
];

export const NET_GEX_DEFS: { key: NetGexKey; label: string }[] = [
  { key: "netGexPos", label: "Net GEX +" },
  { key: "netGexNeg", label: "Net GEX −" },
  { key: "gammaFlip", label: "Gamma Flip" },
  { key: "stNetGexPos", label: "ST Net GEX +" },
  { key: "stNetGexNeg", label: "ST Net GEX −" },
  { key: "stGammaFlip", label: "ST Gamma Flip" },
];

// Same shape as the wall record's anchor/last/changes, kept as a separate field of the same record.
export type NetGexTrack = {
  anchored?: boolean;
  open: Partial<Record<NetGexKey, number>>;
  openAt: Partial<Record<NetGexKey, string>>;
  openExp: Partial<Record<NetGexKey, string>>;
  last: Partial<Record<NetGexKey, number>>;
  lastExp: Partial<Record<NetGexKey, string>>;
  changes: NetGexChange[];
  // Debounce state (shared across clients because it lives in the same server record):
  logged?: Partial<Record<NetGexKey, number>>; // value of the last LOGGED entry (anchor until the first entry)
  loggedExp?: Partial<Record<NetGexKey, string>>;
  pending?: Partial<Record<NetGexKey, { value: number; count: number; at: string; exp?: string }>>; // candidate awaiting confirmation
};
export type NetGexChange = Omit<WallChange, "key"> & { key: NetGexKey };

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
  netGex?: NetGexTrack; // Net GEX +, Net GEX −, Gamma Flip (all exp + ST); absent in older records
  // Captured once, on the first anchored write of the ET day (not refreshed on later readings).
  // Wall History uses these for expected-move bands. Absent on records written before this existed.
  // Kept to two numbers so the 45-day Redis record stays compact.
  dailyMove?: number;
  prevClose?: number;
};

const PREFIX = "arete-wall-history:";
const MAX_CHANGES = 300;
// Net GEX log debounce
export const FLIP_LOG_MIN_PCT = 0.005; // Gamma Flip / ST Gamma Flip: min move vs last logged value, as a fraction of spot (~3.5 pts on SPY)
export const CONFIRM_READINGS = 2; // consecutive readings a new Net GEX value must hold before it is logged
// Walls tied to the shortest expiration: when that expiration rolls (e.g. after 4pm ET),
// a different strike is expected, so it's logged but not shown as "moved".
export const SHORT_DATED: LevelKey[] = [
  "shortCallWall", "shortPutWall", "gammaLevel", "maxPain",
  "stNetGexPos", "stNetGexNeg", "stGammaFlip",
];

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
export function wallsFromPayload(p: any): { values: Partial<Record<LevelKey, number>>; exp: string } {
  const values: Partial<Record<LevelKey, number>> = {};
  const src: Record<LevelKey, unknown> = {
    callWall: p?.callWall,
    putWall: p?.putWall,
    shortCallWall: p?.shortCallWall,
    shortPutWall: p?.shortPutWall,
    gammaLevel: p?.odteWall,
    hvl: p?.hvl,
    maxPain: p?.maxPain,
    netGexPos: p?.netGexPos,
    netGexNeg: p?.netGexNeg,
    gammaFlip: p?.gammaFlip,
    stNetGexPos: p?.stNetGexPos,
    stNetGexNeg: p?.stNetGexNeg,
    stGammaFlip: p?.stGammaFlip,
  };
  for (const k of Object.keys(src) as LevelKey[]) {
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

// Saturday / Sunday on a YYYY-MM-DD ET date. Weekend sessions are not trading days.
export function isWeekendDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(date + "T00:00:00Z").getUTCDay();
  return d === 0 || d === 6;
}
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

// Minimal shape shared by the wall record and the Net GEX sub-record, so one routine applies the rules to both.
type Track<K extends LevelKey> = {
  anchored?: boolean;
  open: Partial<Record<K, number>>;
  openAt: Partial<Record<K, string>>;
  openExp: Partial<Record<K, string>>;
  last: Partial<Record<K, number>>;
  lastExp: Partial<Record<K, string>>;
  changes: (Omit<WallChange, "key"> & { key: K })[];
};

const emptyNetGex = (): NetGexTrack => ({
  anchored: false,
  open: {},
  openAt: {},
  openExp: {},
  last: {},
  lastExp: {},
  changes: [],
});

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
  values: Partial<Record<LevelKey, number>>,
  exp: string,
  nowIso: string,
  spot?: number
): { h: WallHistory | null; write: boolean } {
  const symbol = normSymbol(symbolRaw);
  const now = nowIso;
  const today = etDateOf(now); // ET calendar date right now (not the data timestamp)
  if (!symbol || !today) return { h: null, write: false };
  // Saturday/Sunday ET: never start a record. A weekend hit must not create walls:{SYM}:{Sat|Sun}.
  if (isWeekendDate(today)) return { h: stored, write: false };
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

  // One pass of the anchor/log rules over a track (the wall record itself, or its netGex sub-record).
  const step = <K extends LevelKey>(
    t: Track<K>,
    defs: { key: K }[],
    hadAnchor: boolean
  ) => {
    for (const { key } of defs) {
      const v = values[key];
      if (v === undefined) continue;

      if (!hadAnchor) {
        // Keep `last` current so changes can be tracked once the anchor exists,
        // but no anchor and no log entries before 7:00 AM ET.
        if (afterOpen) {
          t.open[key] = v;
          t.openAt[key] = at;
          if (exp) t.openExp[key] = exp;
        }
        t.last[key] = v;
        if (exp) t.lastExp[key] = exp;
        continue;
      }

      const prev = t.last[key];
      if (prev !== undefined && prev !== v) {
        const dup = t.changes.some((c) => c.key === key && c.from === prev && c.to === v && c.at === at);
        if (!dup) {
          t.changes.push({ key, from: prev, to: v, at, fromExp: t.lastExp[key], toExp: exp || undefined });
          if (t.changes.length > MAX_CHANGES) t.changes.splice(0, t.changes.length - MAX_CHANGES);
        }
      }
      if (t.open[key] === undefined) {
        // level missing at anchor time: its first later value becomes its anchor
        t.open[key] = v;
        t.openAt[key] = at;
        if (exp) t.openExp[key] = exp;
      }
      t.last[key] = v;
      if (exp) t.lastExp[key] = exp;
    }
  };

  // Net GEX logging is debounced (the card itself still shows live values):
  //  - Gamma Flip / ST Gamma Flip: log only if the new value differs from the LAST LOGGED value by at least
  //    FLIP_LOG_MIN_PCT of spot AND the same new value is seen on CONFIRM_READINGS consecutive readings.
  //  - Net GEX +/-, all-exp and ST: log only if the new strike is seen on CONFIRM_READINGS consecutive readings.
  // The pending candidate lives in ng.pending so it survives across requests, clients and compare-and-set retries.
  const stepNetGex = (ng: NetGexTrack, hadAnchor: boolean) => {
    const logged = (ng.logged ||= {});
    const loggedExp = (ng.loggedExp ||= {});
    const pending = (ng.pending ||= {});
    for (const { key } of NET_GEX_DEFS) {
      const v = values[key];
      if (v === undefined) continue;

      if (!hadAnchor) {
        if (afterOpen) {
          ng.open[key] = v;
          ng.openAt[key] = at;
          if (exp) ng.openExp[key] = exp;
          logged[key] = v;
          if (exp) loggedExp[key] = exp;
        }
        ng.last[key] = v;
        if (exp) ng.lastExp[key] = exp;
        continue;
      }
      if (ng.open[key] === undefined) {
        // level missing at anchor time: its first later value becomes its anchor
        ng.open[key] = v;
        ng.openAt[key] = at;
        if (exp) ng.openExp[key] = exp;
      }
      if (logged[key] === undefined) {
        // Records written before debouncing: the last logged entry (if any) is the reference, else the anchor.
        const prior = ng.changes.filter((c) => c.key === key);
        logged[key] = prior.length ? prior[prior.length - 1].to : (ng.open[key] ?? v);
        if (ng.openExp[key]) loggedExp[key] = ng.openExp[key];
      }
      ng.last[key] = v; // live value (card)
      if (exp) ng.lastExp[key] = exp;

      const base = logged[key] as number;
      const isFlip = key === "gammaFlip" || key === "stGammaFlip";
      const bigEnough =
        !isFlip || !(spot && spot > 0) ? v !== base : Math.abs(v - base) >= FLIP_LOG_MIN_PCT * spot;

      if (!bigEnough) {
        delete pending[key]; // back within the band of the last logged value: drop any candidate
        continue;
      }
      const p = pending[key];
      if (p && p.value === v) {
        if (p.at !== at) p.count += 1; // a repeated identical reading (same data timestamp) is not a new reading
      } else {
        pending[key] = { value: v, count: 1, at, exp: exp || undefined };
      }
      const cand = pending[key]!;
      if (cand.count >= CONFIRM_READINGS) {
        const dup = ng.changes.some((c) => c.key === key && c.from === base && c.to === v && c.at === at);
        if (!dup) {
          ng.changes.push({ key, from: base, to: v, at, fromExp: loggedExp[key], toExp: exp || undefined });
          if (ng.changes.length > MAX_CHANGES) ng.changes.splice(0, ng.changes.length - MAX_CHANGES);
        }
        logged[key] = v;
        if (exp) loggedExp[key] = exp;
        delete pending[key];
      }
    }
  };

  const hadAnchor = !!h.anchored;
  step(h as unknown as Track<WallKey>, WALL_DEFS, hadAnchor);
  if (!hadAnchor && afterOpen && Object.keys(h.open).length > 0) h.anchored = true;

  // Net GEX sub-record: same rules and the same 7:00 AM anchor, separate log.
  // (Older records have no netGex field: it is created on the first reading that carries Net GEX values.)
  if (NET_GEX_DEFS.some(({ key }) => values[key] !== undefined)) {
    const ng: NetGexTrack = (h.netGex ||= emptyNetGex());
    const ngHad = !!ng.anchored;
    stepNetGex(ng, ngHad);
    if (!ngHad && afterOpen && Object.keys(ng.open).length > 0) ng.anchored = true;
  }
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
  values: Partial<Record<LevelKey, number>>,
  exp: string,
  nowIso?: string,
  spot?: number
): WallHistory | null {
  const symbol = normSymbol(symbolRaw);
  const now = nowIso || new Date().toISOString();
  if (!symbol) return null;
  const { h: stored } = readStored(symbol);
  const r = applyReading(stored, symbol, asOf, values, exp, now, spot);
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
  return tagFrom(h, key);
}

// Same tag rule for a Net GEX level, read from the separate netGex sub-record.
export function netGexMovedInfo(h: WallHistory | null, key: NetGexKey): MovedInfo | null {
  const ng = h?.netGex;
  if (!ng || ng.anchored === false) return null;
  // The tag follows the last LOGGED (debounced) value, not the live reading.
  const loggedVal = ng.logged?.[key];
  if (loggedVal === undefined) return tagFrom(ng, key);
  const view = { ...ng, last: { ...ng.last, [key]: loggedVal }, lastExp: { ...ng.lastExp, [key]: ng.loggedExp?.[key] ?? ng.lastExp[key] } };
  return tagFrom(view as unknown as Track<NetGexKey>, key);
}

function tagFrom<K extends LevelKey>(t: Track<K>, key: K): MovedInfo | null {
  const open = t.open[key];
  const last = t.last[key];
  if (open === undefined || last === undefined || open === last) return null;
  const mine = t.changes.filter((c) => c.key === key);
  const latest = mine[mine.length - 1];
  if (!latest) return null;
  if (SHORT_DATED.includes(key) && t.openExp[key] && t.lastExp[key] && t.openExp[key] !== t.lastExp[key]) {
    return null; // expiration rolled; not a real move
  }
  return { open, movedAt: latest.at, openAt: t.openAt[key] || "" };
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

export type NetGexLogRow = NetGexChange & { label: string; rolled: boolean };

// Rows for the separate "Net GEX Changes Today" log (newest first). Never mixed into the wall log.
export function netGexLogRows(h: WallHistory | null): NetGexLogRow[] {
  const ng = h?.netGex;
  if (!ng) return [];
  const labels = Object.fromEntries(NET_GEX_DEFS.map((d) => [d.key, d.label])) as Record<NetGexKey, string>;
  return (ng.changes || [])
    .map((c) => ({
      ...c,
      label: labels[c.key],
      rolled: SHORT_DATED.includes(c.key) && !!c.fromExp && !!c.toExp && c.fromExp !== c.toExp,
    }))
    .reverse();
}
