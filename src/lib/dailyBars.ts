/* eslint-disable @typescript-eslint/no-explicit-any */
// Daily OHLC bars for Wall History (server side only).
// Source: Massive / Polygon aggregates, GET /v2/aggs/ticker/{symbol}/range/1/day/{from}/{to}.
// The same POLYGON_API_KEY and api.polygon.io host as the rest of the app (Massive serves this path).
// A missing key or a failed request returns [] — callers draw price-less days instead of throwing.
// Completed ranges are cached for 6 hours; a range that includes today is cached for 60 seconds.

import { nowET } from "./polygon";

export type DailyBar = { date: string; o: number; h: number; l: number; c: number };

const TTL_DONE_MS = 6 * 60 * 60 * 1000;
const TTL_LIVE_MS = 60 * 1000;
const TTL_FAIL_MS = 30 * 1000;

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// Daily aggs are often stamped 00:00 UTC, which is still the previous evening in New York.
// Shifting +6h lands on the ET session date either way (same rule as the Monday-open bar in walls.ts).
export function dailyBarDate(tMs: number): string {
  if (!Number.isFinite(tMs)) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(tMs + 6 * 3600 * 1000));
}

export function parseDailyAggs(json: any, from: string, to: string): DailyBar[] {
  const rows: any[] = Array.isArray(json?.results) ? json.results : [];
  const byDate = new Map<string, DailyBar>();
  for (const r of rows) {
    if (!r || typeof r.t !== "number") continue;
    const date = dailyBarDate(r.t);
    if (!date || date < from || date > to) continue;
    const o = num(r.o);
    const h = num(r.h);
    const l = num(r.l);
    const c = num(r.c);
    if (!o || !h || !l || !c) continue;
    const high = Math.max(h, o, c, l);
    const low = Math.min(l, o, c, h);
    byDate.set(date, { date, o, h: high, l: low, c });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

type Entry = { at: number; ttl: number; value: DailyBar[] };
const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<DailyBar[]>>();

async function load(symbol: string, from: string, to: string): Promise<DailyBar[]> {
  const key = process.env.POLYGON_API_KEY;
  if (!key) return [];
  const url =
    `https://api.polygon.io/v2/aggs/ticker/${encodeURIComponent(symbol)}/range/1/day/` +
    `${from}/${to}?adjusted=true&sort=asc&limit=100&apiKey=${key}`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json?.status === "ERROR" || json?.status === "NOT_AUTHORIZED") {
    throw new Error(json?.message || json?.error || `Polygon error ${res.status}`);
  }
  return parseDailyAggs(json, from, to);
}

export async function fetchDailyBars(symbolRaw: string, from: string, to: string): Promise<DailyBar[]> {
  const symbol = String(symbolRaw || "").trim().toUpperCase().replace(/[^A-Z.\-]/g, "");
  if (!symbol || !from || !to || from > to) return [];
  const today = nowET().date;
  const done = to < today;
  const cacheKey = `d:${symbol}:${from}:${to}`;
  const hit = store.get(cacheKey);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
  const pending = inflight.get(cacheKey);
  if (pending) return pending;
  const p = load(symbol, from, to)
    .then((value) => {
      store.set(cacheKey, { at: Date.now(), ttl: value.length ? (done ? TTL_DONE_MS : TTL_LIVE_MS) : TTL_FAIL_MS, value });
      while (store.size > 200) {
        const oldest = store.keys().next().value;
        if (oldest === undefined) break;
        store.delete(oldest);
      }
      return value;
    })
    .catch(() => {
      store.set(cacheKey, { at: Date.now(), ttl: TTL_FAIL_MS, value: [] });
      return [] as DailyBar[];
    })
    .finally(() => inflight.delete(cacheKey));
  inflight.set(cacheKey, p);
  return p;
}
