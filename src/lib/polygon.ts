/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared Polygon helpers + a tiny in-memory TTL cache, used by /api/walls and /api/chain.

export const MAX_PAGES_PER_WINDOW = 15; // safety cap per expiration window (250 contracts per page)
export const STRIKE_BAND = 0.2; // +/- 20% around previous close
export const MAX_DAYS_OUT = 90; // only look at expirations within ~90 days

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function ymd(d: Date) {
  return d.toISOString().slice(0, 10);
}

// Today's date and time in New York (market time)
export function nowET() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: parseInt(get("hour"), 10) * 60 + parseInt(get("minute"), 10),
  };
}

export function addDays(dateStr: string, days: number) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return ymd(d);
}

// Day of week for a YYYY-MM-DD date: 0 = Sunday ... 6 = Saturday
export function dow(dateStr: string) {
  return new Date(dateStr + "T00:00:00Z").getUTCDay();
}

export function daysBetween(a: string, b: string) {
  return Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);
}

// Fetch one expiration window of the chain, following next_url until done
export async function fetchWindow(
  symbol: string,
  apiKey: string,
  strikeLo: number,
  strikeHi: number,
  expFrom: string,
  expTo: string
) {
  const out: any[] = [];
  let pages = 0;
  let url: string | null =
    `https://api.polygon.io/v3/snapshot/options/${symbol}` +
    `?limit=250&strike_price.gte=${strikeLo}&strike_price.lte=${strikeHi}` +
    `&expiration_date.gte=${expFrom}&expiration_date.lte=${expTo}&apiKey=${apiKey}`;

  while (url && pages < MAX_PAGES_PER_WINDOW) {
    const res: Response = await fetch(url, { cache: "no-store" });
    const json: any = await res.json();
    if (!res.ok || json.status === "ERROR" || json.status === "NOT_AUTHORIZED") {
      throw new Error(json.message || json.error || `Polygon error ${res.status}`);
    }
    if (Array.isArray(json.results)) out.push(...json.results);
    pages++;
    url = json.next_url ? `${json.next_url}&apiKey=${apiKey}` : null;
  }
  return { contracts: out, pages, truncated: !!url };
}

// ---------------------------------------------------------------------------
// In-memory TTL cache (module scope, so it lives as long as the server instance).
// Concurrent requests for the same key share one loader call. Failures are never cached.
// ---------------------------------------------------------------------------
export function makeTtlCache<T>(ttlMs: number, maxEntries = 24) {
  const store = new Map<string, { at: number; value: T }>();
  const inflight = new Map<string, Promise<T>>();

  return async function get(key: string, loader: () => Promise<T>): Promise<T> {
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value as any;

    const pending = inflight.get(key);
    if (pending) return pending as any;

    const p = loader()
      .then((value) => {
        store.set(key, { at: Date.now(), value });
        // drop the oldest entries when over the cap
        while (store.size > maxEntries) {
          const oldest = store.keys().next().value;
          if (oldest === undefined) break;
          store.delete(oldest);
        }
        return value;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p as any;
  };
}

// Shared response headers: CDN (Vercel) keeps results 60s, serves stale up to 120s more while it refreshes.
export const CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
};
export const NO_CACHE_HEADERS = { "Cache-Control": "no-store" };
