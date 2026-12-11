/* eslint-disable @typescript-eslint/no-explicit-any */
// Intraday price bars for the "This Week" chart (server side only).
//   Source order: Polygon aggregates (15-minute bars, POLYGON_API_KEY), then Unusual Whales OHLC (15m) if Polygon
//   fails. If both fail the chart simply draws without a price line.
//   Regular session only (9:30 AM - 4:00 PM ET), so Polygon and Unusual Whales look the same.
// Caching (in memory, per server instance; Vercel's CDN adds its own 15s on /api/walls):
//   - completed days (Monday .. yesterday): one request per symbol per week-so-far, cached 6 hours
//   - today's bars: one request per symbol, cached 60 seconds
//   - failures are cached briefly (30s) so a bad key / outage is not retried on every 15s page refresh
//   - concurrent requests for the same entry share one fetch
import { addDays, dow, nowET } from "./polygon";
import { uwGet } from "./unusualwhales";
import { etDateOf, etMinutesOf } from "./wallHistory";

export type Bar = [number, number]; // [epoch seconds, price]
export type WeekBars = { source: "polygon" | "unusualwhales"; bars: Bar[] };

const BAR_MIN = 15;
const OPEN_MIN = 9 * 60 + 30;
const CLOSE_MIN = 16 * 60;
const TTL_DONE_MS = 6 * 60 * 60 * 1000;
const TTL_LIVE_MS = 60 * 1000;
const TTL_EMPTY_MS = 5 * 60 * 1000;
const TTL_FAIL_MS = 30 * 1000;
const TOTAL_TIMEOUT_MS = 6000; // never hold the page response longer than this for bars

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// One bar -> points: its open at the start (first bar of a day only) and its close at the end.
function pushBar(out: Bar[], seenDay: Set<string>, startMs: number, o: number, c: number) {
  const iso = new Date(startMs).toISOString();
  const day = etDateOf(iso);
  const mins = etMinutesOf(iso);
  if (mins < OPEN_MIN || mins >= CLOSE_MIN) return;
  const sec = Math.round(startMs / 1000);
  if (!seenDay.has(day) && o > 0) {
    seenDay.add(day);
    out.push([sec, o]);
  }
  if (c > 0) out.push([sec + BAR_MIN * 60, c]);
}

// Polygon: { status, results: [{ t (ms, bar start), o, h, l, c, v }] }
export function parsePolygonBars(json: any, from: string, to: string): Bar[] {
  const rows: any[] = Array.isArray(json?.results) ? json.results : [];
  const out: Bar[] = [];
  const seen = new Set<string>();
  rows
    .filter((r) => r && typeof r.t === "number")
    .sort((a, b) => a.t - b.t)
    .forEach((r) => {
      const day = etDateOf(new Date(r.t).toISOString());
      if (day < from || day > to) return;
      pushBar(out, seen, r.t, num(r.o), num(r.c));
    });
  return out;
}

// Unusual Whales: { data: [{ open, close, start_time (ISO), date, market_time: "r" }] } (newest first)
export function parseUwBars(json: any, from: string, to: string): Bar[] {
  const rows: any[] = Array.isArray(json?.data) ? json.data : [];
  const out: Bar[] = [];
  const seen = new Set<string>();
  rows
    .filter((r) => r && r.start_time && (r.market_time === undefined || r.market_time === "r"))
    .map((r) => ({ t: Date.parse(r.start_time), o: num(r.open), c: num(r.close) }))
    .filter((r) => Number.isFinite(r.t))
    .sort((a, b) => a.t - b.t)
    .forEach((r) => {
      const day = etDateOf(new Date(r.t).toISOString());
      if (day < from || day > to) return;
      pushBar(out, seen, r.t, r.o, r.c);
    });
  return out;
}

async function fromPolygon(symbol: string, from: string, to: string): Promise<Bar[]> {
  const key = process.env.POLYGON_API_KEY;
  if (!key) throw new Error("No Polygon key");
  // pad by a day on each side; the parser keeps only bars whose ET date is inside [from, to]
  const url =
    `https://api.polygon.io/v2/aggs/ticker/${encodeURIComponent(symbol)}/range/${BAR_MIN}/minute/` +
    `${addDays(from, -1)}/${addDays(to, 1)}?adjusted=true&sort=asc&limit=5000&apiKey=${key}`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json?.status === "ERROR" || json?.status === "NOT_AUTHORIZED") {
    throw new Error(json?.message || json?.error || `Polygon error ${res.status}`);
  }
  return parsePolygonBars(json, from, to);
}

async function fromUw(symbol: string, from: string, to: string): Promise<Bar[]> {
  const key = process.env.UNUSUAL_WHALES_API_KEY;
  if (!key) throw new Error("No Unusual Whales key");
  const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1);
  const limit = Math.min(500, days * 27 + 10);
  const json = await uwGet(
    `/api/stock/${encodeURIComponent(symbol)}/ohlc/${BAR_MIN}m?end_date=${to}&limit=${limit}&market_time%5B%5D=r`,
    key
  );
  return parseUwBars(json, from, to);
}

type Entry = { at: number; ttl: number; value: WeekBars | null };
const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<WeekBars | null>>();

async function load(symbol: string, from: string, to: string): Promise<WeekBars | null> {
  try {
    return { source: "polygon", bars: await fromPolygon(symbol, from, to) };
  } catch {
    // fall through to Unusual Whales
  }
  try {
    return { source: "unusualwhales", bars: await fromUw(symbol, from, to) };
  } catch {
    return null;
  }
}

function cached(key: string, doneTtl: number, symbol: string, from: string, to: string): Promise<WeekBars | null> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return Promise.resolve(hit.value);
  const pending = inflight.get(key);
  if (pending) return pending;
  const p = load(symbol, from, to)
    .then((value) => {
      const ttl = !value ? TTL_FAIL_MS : value.bars.length === 0 ? Math.min(doneTtl, TTL_EMPTY_MS) : doneTtl;
      store.set(key, { at: Date.now(), ttl, value });
      while (store.size > 300) {
        const oldest = store.keys().next().value;
        if (oldest === undefined) break;
        store.delete(oldest);
      }
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// Bars for Monday..Friday of the week starting `monday` (ET dates), up to now. Null if no source works.
export async function weekBars(symbolRaw: string, monday: string): Promise<WeekBars | null> {
  const symbol = String(symbolRaw || "").trim().toUpperCase().replace(/[^A-Z.\-]/g, "");
  if (!symbol || dow(monday) !== 1) return null;
  const friday = addDays(monday, 4);
  const today = nowET().date;
  if (today < monday) return null;
  const doneTo = addDays(today, -1) < friday ? addDays(today, -1) : friday; // last fully completed day
  const parts: Promise<WeekBars | null>[] = [];
  if (doneTo >= monday) parts.push(cached(`h:${symbol}:${monday}:${doneTo}`, TTL_DONE_MS, symbol, monday, doneTo));
  if (today <= friday && dow(today) >= 1 && dow(today) <= 5) parts.push(cached(`t:${symbol}:${today}`, TTL_LIVE_MS, symbol, today, today));
  if (!parts.length) return null;
  const all = Promise.all(parts).then((rs) => {
    const ok = rs.filter((r): r is WeekBars => !!r);
    if (!ok.length) return null;
    const bars = ok.flatMap((r) => r.bars).sort((a, b) => a[0] - b[0]);
    return bars.length ? ({ source: ok[ok.length - 1].source, bars } as WeekBars) : null;
  });
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), TOTAL_TIMEOUT_MS));
  return Promise.race([all, timeout]).catch(() => null);
}
