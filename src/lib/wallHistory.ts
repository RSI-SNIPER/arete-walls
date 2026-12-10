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
  open: Partial<Record<WallKey, number>>; // first reading of the day, per wall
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

const storageKey = (symbol: string, date: string) => `${PREFIX}${symbol}:${date}`;

export function readHistory(symbol: string, date: string): WallHistory | null {
  try {
    const raw = localStorage.getItem(storageKey(symbol, date));
    if (!raw) return null;
    const h = JSON.parse(raw) as WallHistory;
    if (!h || h.v !== 1 || h.symbol !== symbol || h.date !== date) return null;
    h.open ||= {};
    h.openAt ||= {};
    h.openExp ||= {};
    h.last ||= {};
    h.lastExp ||= {};
    h.changes ||= [];
    return h;
  } catch {
    return null;
  }
}

function pruneOldDays(symbol: string, keepDate: string) {
  try {
    const drop: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX + symbol + ":") && k !== storageKey(symbol, keepDate)) drop.push(k);
    }
    drop.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

// Record one reading (from /api/walls). Returns the updated history.
export function recordReading(symbol: string, asOf: string, values: Partial<Record<WallKey, number>>, exp: string): WallHistory | null {
  const date = etDateOf(asOf || Date.now());
  if (!symbol || !date) return null;
  const at = asOf && !isNaN(new Date(asOf).getTime()) ? new Date(asOf).toISOString() : new Date().toISOString();

  const h: WallHistory = readHistory(symbol, date) || {
    v: 1,
    symbol,
    date,
    open: {},
    openAt: {},
    openExp: {},
    last: {},
    lastExp: {},
    changes: [],
  };

  for (const { key } of WALL_DEFS) {
    const v = values[key];
    if (v === undefined) continue;
    if (h.open[key] === undefined) {
      h.open[key] = v;
      h.openAt[key] = at;
      if (exp) h.openExp[key] = exp;
      h.last[key] = v;
      if (exp) h.lastExp[key] = exp;
      continue;
    }
    const prev = h.last[key];
    if (prev !== undefined && prev !== v) {
      h.changes.push({
        key,
        from: prev,
        to: v,
        at,
        fromExp: h.lastExp[key],
        toExp: exp || undefined,
      });
      if (h.changes.length > MAX_CHANGES) h.changes.splice(0, h.changes.length - MAX_CHANGES);
    }
    h.last[key] = v;
    if (exp) h.lastExp[key] = exp;
  }

  try {
    localStorage.setItem(storageKey(symbol, date), JSON.stringify(h));
    pruneOldDays(symbol, date);
  } catch {
    // storage full / blocked: still return the in-memory history
  }
  return h;
}

export type MovedInfo = { open: number; movedAt: string; openAt: string };

// Tag info if this wall differs from its first reading of the day.
export function movedInfo(h: WallHistory | null, key: WallKey): MovedInfo | null {
  if (!h) return null;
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
