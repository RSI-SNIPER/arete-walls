/* eslint-disable @typescript-eslint/no-explicit-any */
// Unusual Whales REST client. Used as a fallback when Polygon/Massive fails.
// Auth: Authorization: Bearer <UNUSUAL_WHALES_API_KEY>
// Docs: https://api.unusualwhales.com/docs  (Bearer, concurrent limit 3 on Basic/Advanced)

import { HttpError, MAX_DAYS_OUT, STRIKE_BAND, addDays, nowET } from "./polygon";
import type { Slim } from "./walls";

const UW_BASE = "https://api.unusualwhales.com";
const PAGE_LIMIT = 500;
const MAX_PAGES = 40; // safety: 40 * 500 = 20k contracts
// API Basic / Advanced allow 3 concurrent REST requests across the token.
const MAX_CONCURRENT = 3;

export type UwFetchResult = {
  spot: number;
  prevClose: number;
  mondayOpen: number;
  mondayDate: string;
  contracts: Slim[];
  pagesFetched: number;
  truncated: boolean;
};

function num(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}
function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = num(v);
  return Number.isFinite(n) ? n : null;
}

// OSI: TICKER + YYMMDD + C|P + strike*1000 (8 digits). Ticker can include digits (e.g. BRK.B style rare).
const OSI_RE = /^([A-Z.\-]+)(\d{6})([CP])(\d{8})$/;

export function parseOsi(optionSymbol: string): { underlying: string; exp: string; type: "call" | "put"; k: number } | null {
  const m = OSI_RE.exec(optionSymbol || "");
  if (!m) return null;
  const yy = m[2].slice(0, 2);
  const mm = m[2].slice(2, 4);
  const dd = m[2].slice(4, 6);
  const century = parseInt(yy, 10) >= 70 ? "19" : "20";
  return {
    underlying: m[1],
    exp: `${century}${yy}-${mm}-${dd}`,
    type: m[3] === "C" ? "call" : "put",
    k: parseInt(m[4], 10) / 1000,
  };
}

// ---- Black-Scholes, only to fill gaps UW leaves (IV is last-trade IV, so untraded contracts have none) ----
const RATE = 0.04; // flat risk-free rate; dividends ignored
const normPdf = (x: number) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
function normCdf(x: number) {
  // Abramowitz-Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}
function bsPrice(type: "call" | "put", S: number, K: number, T: number, v: number) {
  const sq = v * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (RATE + 0.5 * v * v) * T) / sq;
  const d2 = d1 - sq;
  const df = Math.exp(-RATE * T);
  return type === "call" ? S * normCdf(d1) - K * df * normCdf(d2) : K * df * normCdf(-d2) - S * normCdf(-d1);
}
export function bsGamma(S: number, K: number, T: number, v: number) {
  if (!(S > 0 && K > 0 && T > 0 && v > 0)) return 0;
  const d1 = (Math.log(S / K) + (RATE + 0.5 * v * v) * T) / (v * Math.sqrt(T));
  return normPdf(d1) / (S * v * Math.sqrt(T));
}
// Implied vol from a price by bisection; null when the price is outside no-arbitrage bounds.
export function bsImpliedVol(type: "call" | "put", price: number, S: number, K: number, T: number): number | null {
  if (!(price > 0 && S > 0 && K > 0 && T > 0)) return null;
  let lo = 0.005, hi = 5;
  if (price <= bsPrice(type, S, K, T, lo) || price >= bsPrice(type, S, K, T, hi)) return null;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (bsPrice(type, S, K, T, mid) > price) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}
// Years until 4:00pm ET on the expiration date (floored at 15 minutes).
function yearsToExpiry(exp: string, nowMs: number) {
  const noonUtc = new Date(exp + "T12:00:00Z");
  const off = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" })
    .formatToParts(noonUtc).find((p) => p.type === "timeZoneName")?.value || "GMT-5";
  const hours = -parseInt(off.replace("GMT", "") || "-5", 10); // GMT-5 -> 5
  const closeMs = Date.parse(exp + "T16:00:00Z") + hours * 3600_000;
  return Math.max(closeMs - nowMs, 15 * 60_000) / (365 * 24 * 3600_000);
}

// Tiny semaphore so we never exceed UW's concurrent limit.
let inFlight = 0;
const waiters: Array<() => void> = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (inFlight >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => waiters.push(resolve));
  }
  inFlight++;
  try {
    return await fn();
  } finally {
    inFlight--;
    const next = waiters.shift();
    if (next) next();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Retries 429 (concurrent limit, e.g. two server instances at once) and 5xx with jittered backoff.
export async function uwGet(path: string, apiKey: string): Promise<any> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await uwGetOnce(path, apiKey);
    } catch (e) {
      lastErr = e;
      const status = e instanceof HttpError ? e.status : 0;
      if (status !== 429 && status < 500) throw e;
      await sleep(250 * 2 ** attempt + Math.random() * 250);
    }
  }
  throw lastErr;
}

async function uwGetOnce(path: string, apiKey: string): Promise<any> {
  return withSlot(async () => {
    const res = await fetch(`${UW_BASE}${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
    });
    let json: any = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (res.status === 401 || res.status === 403) {
      throw new HttpError(res.status, (json && (json.message || json.error)) || "Unusual Whales auth failed");
    }
    if (res.status === 429) {
      const code = json?.code || "rate_limited";
      throw new HttpError(429, `Unusual Whales rate limit (${code})`);
    }
    if (!res.ok) {
      throw new HttpError(res.status, (json && (json.message || json.error)) || `Unusual Whales error ${res.status}`);
    }
    return json;
  });
}

async function fetchStockState(symbol: string, apiKey: string) {
  const json = await uwGet(`/api/stock/${encodeURIComponent(symbol)}/stock-state`, apiKey);
  const d = json?.data;
  if (!d) throw new HttpError(404, `No Unusual Whales price data for ${symbol}`);
  // Prefer live close (intraday last) then prev_close.
  const spot = num(d.close) || num(d.prev_close);
  const prevClose = num(d.prev_close) || spot;
  if (!spot) throw new HttpError(404, `No Unusual Whales price data for ${symbol}`);
  return { spot, prevClose };
}

async function fetchMondayOpen(symbol: string, apiKey: string, weekMonday: string, weekFriday: string, today: string) {
  // Regular-session daily bars; take the first trading day on/after weekMonday up through weekFriday/today.
  const end = today < weekFriday ? today : weekFriday;
  try {
    const json = await uwGet(
      `/api/stock/${encodeURIComponent(symbol)}/ohlc/1d?end_date=${end}&limit=10&market_time%5B%5D=r`,
      apiKey
    );
    const rows: any[] = Array.isArray(json?.data) ? json.data : [];
    const regular = rows
      .filter((r) => r && r.market_time === "r" && r.date >= weekMonday && r.date <= end)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (regular.length > 0 && num(regular[0].open) > 0) {
      return { mondayOpen: num(regular[0].open), mondayDate: String(regular[0].date) };
    }
  } catch {
    // leave empty — walls math tolerates N/A monday open
  }
  return { mondayOpen: 0, mondayDate: "" };
}

async function fetchContractsPage(
  symbol: string,
  apiKey: string,
  minExpiry: string,
  maxExpiry: string,
  page: number
): Promise<any[]> {
  const qs =
    `min_expiry=${minExpiry}&max_expiry=${maxExpiry}` +
    `&order=expiry&direction=asc&limit=${PAGE_LIMIT}&page=${page}`;
  const json = await uwGet(`/api/stock/${encodeURIComponent(symbol)}/option-contracts?${qs}`, apiKey);
  return Array.isArray(json?.data) ? json.data : [];
}

async function fetchAllContracts(
  symbol: string,
  apiKey: string,
  minExpiry: string,
  maxExpiry: string
): Promise<{ raw: any[]; pages: number; truncated: boolean }> {
  // Page 0 first so we know if more pages exist; then fetch remaining with concurrency ≤ 3.
  const first = await fetchContractsPage(symbol, apiKey, minExpiry, maxExpiry, 0);
  let pages = 1;
  let truncated = false;
  const raw: any[] = [...first];
  if (first.length < PAGE_LIMIT) return { raw, pages, truncated };

  // Probe pages 1..MAX until a short page; batch with MAX_CONCURRENT.
  let nextPage = 1;
  let done = false;
  while (!done && nextPage < MAX_PAGES) {
    const batch: number[] = [];
    while (batch.length < MAX_CONCURRENT && nextPage < MAX_PAGES) {
      batch.push(nextPage++);
    }
    const results = await Promise.all(
      batch.map((p) => fetchContractsPage(symbol, apiKey, minExpiry, maxExpiry, p))
    );
    pages += results.length;
    for (const rows of results) {
      raw.push(...rows);
      if (rows.length < PAGE_LIMIT) done = true;
    }
  }
  if (!done && nextPage >= MAX_PAGES) truncated = true;
  return { raw, pages, truncated };
}

export async function fetchUwBundleInputs(symbol: string): Promise<UwFetchResult> {
  const apiKey = process.env.UNUSUAL_WHALES_API_KEY;
  if (!apiKey) throw new HttpError(500, "Unusual Whales API key missing");

  const now = nowET();
  const today = now.date;
  const minExpiry = today;
  const maxExpiry = addDays(today, MAX_DAYS_OUT);

  // Price + chain in parallel (2 of the 3 concurrent slots). Monday open needs week bounds,
  // so compute those first from ET date (no API), then fire all three.
  const todayDow = new Date(today + "T00:00:00Z").getUTCDay(); // 0 Sun ... 5 Fri
  let daysToFriday = (5 - todayDow + 7) % 7;
  const afterClose = now.minutes >= 16 * 60;
  const fridayDone = (todayDow === 5 && afterClose) || todayDow === 6 || todayDow === 0;
  if (fridayDone) daysToFriday += 7;
  const weekFriday = addDays(today, daysToFriday);
  const weekMonday = addDays(weekFriday, -4);

  const [state, chain, monday] = await Promise.all([
    fetchStockState(symbol, apiKey),
    fetchAllContracts(symbol, apiKey, minExpiry, maxExpiry),
    fetchMondayOpen(symbol, apiKey, weekMonday, weekFriday, today),
  ]);

  const { spot, prevClose } = state;
  const refPrice = prevClose || spot;
  const strikeLo = refPrice * (1 - STRIKE_BAND);
  const strikeHi = refPrice * (1 + STRIKE_BAND);

  // Fill missing gamma from the other side at the same strike/exp (same rule as Polygon path).
  const gammaByKey: Record<string, number> = {};
  const ivByKey: Record<string, number> = {};
  const parsed: Array<{ row: any; meta: NonNullable<ReturnType<typeof parseOsi>> }> = [];
  for (const row of chain.raw) {
    const meta = parseOsi(row.option_symbol);
    if (!meta) continue;
    if (meta.k < strikeLo || meta.k > strikeHi) continue;
    if (afterClose && meta.exp === today) continue;
    parsed.push({ row, meta });
    const g = num(row.gamma);
    if (g > 0) gammaByKey[`${meta.exp}|${meta.k}`] = g;
    const iv = numOrNull(row.implied_volatility);
    if (iv && iv > 0 && iv <= 5) ivByKey[`${meta.exp}|${meta.k}`] = iv;
  }

  const nowMs = Date.now();
  const contracts: Slim[] = parsed.map(({ row, meta }) => {
    const bid = numOrNull(row.nbbo_bid);
    const ask = numOrNull(row.nbbo_ask);
    const T = yearsToExpiry(meta.exp, nowMs);
    let ivRaw = numOrNull(row.implied_volatility);
    if (!(ivRaw && ivRaw > 0)) {
      // No trade today (UW IV is last-trade IV). Use the other side's IV at the same strike/exp,
      // else derive it from the NBBO mid, but only out of the money (deep ITM mids give bad IVs).
      const otm = meta.type === "call" ? meta.k >= spot : meta.k <= spot;
      ivRaw =
        ivByKey[`${meta.exp}|${meta.k}`] ||
        (otm && bid !== null && ask !== null && bid > 0 && ask >= bid
          ? bsImpliedVol(meta.type, (bid + ask) / 2, spot, meta.k, T)
          : null);
    }
    let g = num(row.gamma) || gammaByKey[`${meta.exp}|${meta.k}`] || 0;
    if (!g && ivRaw && ivRaw > 0 && ivRaw <= 5) g = bsGamma(spot, meta.k, T, ivRaw);
    return {
      exp: meta.exp,
      k: meta.k,
      type: meta.type,
      oi: num(row.open_interest) || 0,
      vol: num(row.volume) || 0,
      iv: ivRaw,
      gamma: g,
      bid,
      ask,
    };
  });

  if (contracts.length === 0) throw new HttpError(404, "No options data from Unusual Whales");

  return {
    spot,
    prevClose,
    mondayOpen: monday.mondayOpen,
    mondayDate: monday.mondayDate,
    contracts,
    pagesFetched: chain.pages,
    truncated: chain.truncated,
  };
}
