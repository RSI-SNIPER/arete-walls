/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared walls computation. One cached "bundle" per symbol feeds both /api/walls and /api/chain,
// so a symbol lookup costs one round of Polygon calls no matter which page asks (per cache window).
import {
  HttpError,
  MAX_DAYS_OUT,
  STRIKE_BAND,
  addDays,
  daysBetween,
  dow,
  fetchWindow,
  makeTtlCache,
  nowET,
} from "./polygon";
import { fetchUwBundleInputs } from "./unusualwhales";
import { netGexOf } from "./netgex";

const MIN_GAMMA_COVERAGE = 0.5; // use gamma only if >=50% of open interest has a gamma value
export const CACHE_TTL_MS = 15_000; // in-memory TTL per symbol (was 60s)
export const MAX_CHAIN_EXPIRATIONS = 8;

// A trimmed-down contract: only what the walls math and the chain table need.
export type Slim = {
  exp: string;
  k: number; // strike
  type: string; // "call" | "put"
  oi: number;
  vol: number;
  iv: number | null; // raw Polygon implied vol (decimal)
  gamma: number; // gamma with the empty side filled from the other side at same strike/exp
  bid: number | null;
  ask: number | null;
};

export type ExpInfo = { date: string; dte: number; tag: "" | "Weekly" | "Monthly" };

export type WallsBundle = {
  source: "polygon" | "unusualwhales"; // which provider this bundle came from
  asOf: string; // ISO timestamp of when this was computed
  payload: Record<string, any>; // exactly what /api/walls returns (minus asOf)
  spot: number;
  today: string;
  expirations: ExpInfo[]; // chips for the chain page
  allExpirations: string[];
  hvl: number;
  chainContracts: Slim[]; // contracts for the chips' expirations only (keeps memory small)
};

const validIV = (v: any) => (typeof v === "number" && v > 0 && v <= 5 ? v : 0);

// ---- generic walls math on Slim contracts ----------------------------------

export function basisFor(list: Slim[]): "gamma" | "oi" {
  let oiAll = 0, oiGamma = 0;
  for (const c of list) {
    oiAll += c.oi;
    if (c.gamma > 0) oiGamma += c.oi;
  }
  return oiAll > 0 && oiGamma / oiAll >= MIN_GAMMA_COVERAGE ? "gamma" : "oi";
}

export const scoreOf = (c: Slim, basis: "gamma" | "oi", spot: number) => {
  if (!c.oi) return 0;
  return basis === "gamma" ? c.gamma * c.oi * 100 * spot : c.oi; // gamma notional in dollars
};

// Call wall = top call strike above spot, put wall = top put strike below spot
export function getWalls(list: Slim[], basis: "gamma" | "oi", spot: number) {
  const callScore: Record<number, number> = {};
  const putScore: Record<number, number> = {};
  for (const c of list) {
    const score = scoreOf(c, basis, spot);
    if (!c.k || !score) continue;
    if (c.type === "call") callScore[c.k] = (callScore[c.k] || 0) + score;
    else if (c.type === "put") putScore[c.k] = (putScore[c.k] || 0) + score;
  }
  let callWall = 0, maxCall = 0, putWall = 0, maxPut = 0;
  for (const [s, v] of Object.entries(callScore)) {
    const k = parseFloat(s);
    if (k > spot && v > maxCall) { maxCall = v; callWall = k; }
  }
  for (const [s, v] of Object.entries(putScore)) {
    const k = parseFloat(s);
    if (k < spot && v > maxPut) { maxPut = v; putWall = k; }
  }
  return { callWall, putWall };
}

// Gamma wall: strike with the largest combined call+put score on one expiration
export function gammaLevelOf(list: Slim[], basis: "gamma" | "oi", spot: number) {
  const totals: Record<number, number> = {};
  for (const c of list) {
    const score = scoreOf(c, basis, spot);
    if (!c.k || !score) continue;
    totals[c.k] = (totals[c.k] || 0) + score;
  }
  let wall = 0, max = 0;
  for (const [s, v] of Object.entries(totals)) {
    if (v > max) { max = v; wall = parseFloat(s); }
  }
  return wall;
}

// Standard min-pain strike on one expiration
export function maxPainOf(list: Slim[]) {
  const strikes = Array.from(new Set(list.filter((c) => c.k).map((c) => c.k))).sort((a, b) => a - b);
  let maxPain = 0, minPain = Infinity;
  for (const K of strikes) {
    let pain = 0;
    for (const c of list) {
      if (!c.k || !c.oi) continue;
      if (c.type === "call") pain += c.oi * Math.max(0, K - c.k) * 100;
      else if (c.type === "put") pain += c.oi * Math.max(0, c.k - K) * 100;
    }
    if (pain < minPain) { minPain = pain; maxPain = K; }
  }
  if (!list.some((c) => c.oi > 0)) maxPain = 0; // no OI data
  return maxPain;
}

const oiAt = (list: Slim[], strike: number, type: "call" | "put") => {
  if (!strike) return 0;
  let sum = 0;
  for (const c of list) if (c.k === strike && c.type === type) sum += c.oi;
  return sum;
};

// third Friday of the month = standard monthly expiration
function isMonthly(dateStr: string) {
  if (dow(dateStr) !== 5) return false;
  const day = parseInt(dateStr.slice(8, 10), 10);
  return day >= 15 && day <= 21;
}

// ---- data sources ------------------------------------------------------------
// Each source returns the same inputs; the walls math below does not care where they came from.

export type DataSource = "polygon" | "unusualwhales";

type SourceInputs = {
  spot: number;
  prevClose: number;
  mondayOpen: number;
  mondayDate: string;
  contracts: Slim[]; // already strike-banded, today's expiration removed after the close
  pagesFetched: number;
  truncated: boolean;
};

// Friday that ends the current week (next week's after Friday's close / on weekends), and its Monday.
function weekBounds(today: string, afterClose: boolean) {
  const todayDow = dow(today); // 0 Sun ... 5 Fri, 6 Sat
  let daysToFriday = (5 - todayDow + 7) % 7;
  const fridayDone = (todayDow === 5 && afterClose) || todayDow === 6 || todayDow === 0;
  if (fridayDone) daysToFriday += 7;
  const weekFriday = addDays(today, daysToFriday);
  return { weekFriday, weekMonday: addDays(weekFriday, -4) };
}

async function loadPolygon(symbol: string): Promise<SourceInputs> {
  const apiKey = process.env.POLYGON_API_KEY;
  if (!apiKey) throw new HttpError(500, "API key missing");

  // Previous close (4pm spot) + live price, fetched together
  const [prevRes, quoteRes] = await Promise.all([
    fetch(`https://api.polygon.io/v2/aggs/ticker/${symbol}/prev?adjusted=true&apiKey=${apiKey}`, { cache: "no-store" }),
    fetch(`https://api.polygon.io/v2/snapshot/locale/us/markets/stocks/tickers/${symbol}?apiKey=${apiKey}`, { cache: "no-store" }),
  ]);
  const prevData: any = await prevRes.json();
  const quoteData: any = await quoteRes.json();
  // A failed stock snapshot (e.g. NOT_AUTHORIZED during a Massive outage) would leave a stale spot: use the backup instead.
  if (!quoteRes.ok || quoteData.status === "ERROR" || quoteData.status === "NOT_AUTHORIZED") {
    throw new Error(quoteData.message || quoteData.error || `Polygon error ${quoteRes.status}`);
  }

  const prevClose: number = prevData.results?.[0]?.c || 0;
  const ticker = quoteData.ticker || {};
  const livePrice: number =
    ticker.lastTrade?.p || ticker.min?.c || ticker.prevDay?.c || prevClose || 0;

  if (!livePrice) throw new HttpError(404, `No price data for ${symbol}`);

  const refPrice = prevClose || livePrice;
  const strikeLo = Math.floor(refPrice * (1 - STRIKE_BAND));
  const strikeHi = Math.ceil(refPrice * (1 + STRIKE_BAND));

  // Options chain: split by expiration window and fetch the windows in parallel
  const now = nowET();
  const today = now.date;
  const windows: [string, string][] = [
    [today, addDays(today, 3)],
    [addDays(today, 4), addDays(today, 10)],
    [addDays(today, 11), addDays(today, 30)],
    [addDays(today, 31), addDays(today, MAX_DAYS_OUT)],
  ];
  const results = await Promise.all(
    windows.map(([a, b]) => fetchWindow(symbol, apiKey, strikeLo, strikeHi, a, b))
  );
  let raw: any[] = results.flatMap((r) => r.contracts);
  const pagesFetched = results.reduce((n, r) => n + r.pages, 0);
  const truncated = results.some((r) => r.truncated);

  // After the 4pm ET close, today's expiration is finished: skip it so the
  // "shortest expiration" is the next live one.
  const afterClose = now.minutes >= 16 * 60;
  if (afterClose) {
    raw = raw.filter((c) => c.details?.expiration_date !== today);
  }

  if (raw.length === 0) throw new HttpError(404, "No options data");

  // Gamma per contract. Polygon often leaves gamma empty on one side (usually the
  // in-the-money one). Call and put gamma at the same strike/expiration are the same,
  // so fill the gap from the other side.
  const gammaByKey: Record<string, number> = {};
  for (const c of raw) {
    const g = c.greeks?.gamma || 0;
    if (g > 0) gammaByKey[`${c.details?.expiration_date}|${c.details?.strike_price}`] = g;
  }
  const contracts: Slim[] = raw.map((c) => ({
    exp: c.details?.expiration_date || "",
    k: c.details?.strike_price || 0,
    type: c.details?.contract_type || "",
    oi: c.open_interest || 0,
    vol: c.day?.volume || 0,
    iv: typeof c.implied_volatility === "number" ? c.implied_volatility : null,
    gamma: c.greeks?.gamma || gammaByKey[`${c.details?.expiration_date}|${c.details?.strike_price}`] || 0,
    bid: typeof c.last_quote?.bid === "number" ? c.last_quote.bid : null,
    ask: typeof c.last_quote?.ask === "number" ? c.last_quote.ask : null,
  }));

  // Monday (or first trading day of the week) regular-session open, from daily bars
  const { weekFriday, weekMonday } = weekBounds(today, afterClose);
  let mondayOpen = 0;
  let mondayDate = "";
  try {
    const barsTo = today < weekFriday ? today : weekFriday;
    const barsRes = await fetch(
      `https://api.polygon.io/v2/aggs/ticker/${symbol}/range/1/day/${weekMonday}/${barsTo}?adjusted=true&sort=asc&limit=10&apiKey=${apiKey}`,
      { cache: "no-store" }
    );
    const barsData: any = await barsRes.json();
    const bars: any[] = Array.isArray(barsData.results) ? barsData.results : [];
    if (bars.length > 0 && bars[0].o) {
      mondayOpen = bars[0].o;
      // Some Polygon daily bars are stamped 9pm ET the evening before; +6h lands on the trading date either way.
      mondayDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(bars[0].t + 6 * 3600 * 1000));
    }
  } catch {
    // leave N/A
  }

  return { spot: livePrice, prevClose, mondayOpen, mondayDate, contracts, pagesFetched, truncated };
}

// Polygon first; on any Polygon error (or empty chain) fall back to Unusual Whales.
async function loadInputs(symbol: string): Promise<{ source: DataSource; input: SourceInputs }> {
  try {
    return { source: "polygon", input: await loadPolygon(symbol) };
  } catch (polyErr) {
    const polyMsg = polyErr instanceof Error ? polyErr.message : String(polyErr);
    if (!process.env.UNUSUAL_WHALES_API_KEY) throw polyErr; // no backup configured
    try {
      return { source: "unusualwhales", input: await fetchUwBundleInputs(symbol) };
    } catch (uwErr) {
      const uwMsg = uwErr instanceof Error ? uwErr.message : String(uwErr);
      console.error(`[walls] ${symbol}: Polygon failed (${polyMsg}); Unusual Whales failed (${uwMsg})`);
      // Both down: report the primary error, but keep a clean 404 if the symbol simply has no data.
      if (polyErr instanceof HttpError && uwErr instanceof HttpError && polyErr.status === 404 && uwErr.status === 404) throw polyErr;
      throw new HttpError(502, `${polyMsg} (backup: ${uwMsg})`);
    }
  }
}

// ---- compute ----------------------------------------------------------------

async function computeBundle(symbol: string): Promise<WallsBundle> {
  const { source, input } = await loadInputs(symbol);
  const { spot: livePrice, prevClose, mondayOpen, mondayDate, contracts, pagesFetched, truncated } = input;
  const now = nowET();
  const today = now.date;
  const afterClose = now.minutes >= 16 * 60;
  if (contracts.length === 0) throw new HttpError(404, "No options data");

  // Group by expiration
  const byExp: Record<string, Slim[]> = {};
  for (const c of contracts) {
    if (!c.exp) continue;
    (byExp[c.exp] ||= []).push(c);
  }
  const expirations = Object.keys(byExp).sort();
  const shortestExp = expirations[0];
  const shortContracts = byExp[shortestExp] || [];
  const odteIsToday = shortestExp === today;

  // Weekly expiration: the Friday that ends the current week.
  // After Friday's 4pm ET close (and on weekends) use next week's Friday.
  const { weekFriday, weekMonday } = weekBounds(today, afterClose);

  // Nearest listed expiration on or before that Friday (handles Friday holidays)
  let weeklyExp = "";
  for (const e of expirations) {
    if (e <= weekFriday && e >= weekMonday) weeklyExp = e;
  }
  if (!weeklyExp) {
    for (const e of expirations) {
      if (e <= weekFriday) weeklyExp = e;
    }
  }

  const scoreBasis = basisFor(contracts);
  const shortScoreBasis = basisFor(shortContracts);
  const shortDated = getWalls(shortContracts, shortScoreBasis, livePrice);
  const total = getWalls(contracts, scoreBasis, livePrice);
  const odteWall = gammaLevelOf(shortContracts, shortScoreBasis, livePrice);

  // Daily move: strike closest to previous close on the closest expiration,
  // average of that strike's call IV and put IV (already decimal).
  // Ignore junk IVs (Polygon sometimes returns placeholders like 20).
  let dailyMove = 0;
  let atmStrike = 0;
  if (prevClose > 0) {
    let best = Infinity;
    for (const c of shortContracts) {
      if (!c.k || !validIV(c.iv)) continue;
      const dist = Math.abs(c.k - prevClose);
      if (dist < best) { best = dist; atmStrike = c.k; }
    }
    const atRows = shortContracts.filter((c) => c.k === atmStrike);
    const callIV = validIV(atRows.find((c) => c.type === "call" && validIV(c.iv))?.iv);
    const putIV = validIV(atRows.find((c) => c.type === "put" && validIV(c.iv))?.iv);
    const ivs = [callIV, putIV].filter((v) => v > 0);
    if (ivs.length > 0) {
      const avgIV = ivs.reduce((a, b) => a + b, 0) / ivs.length;
      dailyMove = (avgIV / Math.sqrt(252)) * prevClose;
    }
  }
  const weeklyMove = dailyMove * Math.sqrt(5);

  // HVL: strike with highest total open interest (calls + puts, all expirations)
  const totalOI: Record<number, number> = {};
  for (const c of contracts) {
    if (!c.k) continue;
    totalOI[c.k] = (totalOI[c.k] || 0) + c.oi;
  }
  let hvl = 0, maxOI = 0;
  for (const [s, oi] of Object.entries(totalOI)) {
    if (oi > maxOI) { maxOI = oi; hvl = parseFloat(s); }
  }

  const maxPain = maxPainOf(shortContracts);

  // Net GEX levels (added alongside the existing walls; those are unchanged)
  const netAll = netGexOf(contracts, livePrice);
  const netShort = netGexOf(shortContracts, livePrice);
  const orNA = (v: number | null) => (v === null ? "N/A" : v);

  // Open interest at each wall strike (call OI for call walls, put OI for put walls),
  // over the same expirations used for that wall.
  const callWallOI = oiAt(contracts, total.callWall, "call");
  const putWallOI = oiAt(contracts, total.putWall, "put");
  const shortCallWallOI = oiAt(shortContracts, shortDated.callWall, "call");
  const shortPutWallOI = oiAt(shortContracts, shortDated.putWall, "put");

  const payload = {
    symbol,
    source,
    spot: Number(livePrice).toFixed(2),
    prevClose: prevClose ? Number(prevClose).toFixed(2) : "N/A",
    callWall: total.callWall || "N/A",
    putWall: total.putWall || "N/A",
    shortCallWall: shortDated.callWall || "N/A",
    shortPutWall: shortDated.putWall || "N/A",
    odteWall: odteWall || "N/A",
    hvl: hvl || "N/A",
    maxPain: maxPain || "N/A",
    dailyMove: dailyMove ? dailyMove.toFixed(2) : "N/A",
    weeklyMove: weeklyMove ? weeklyMove.toFixed(2) : "N/A",
    shortestExp: shortestExp || "N/A",
    odteIsToday,
    atmStrike: atmStrike || "N/A",
    scoreBasis,
    shortScoreBasis,
    contractsCount: contracts.length,
    pagesFetched,
    truncated,
    callWallOI: callWallOI || "N/A",
    putWallOI: putWallOI || "N/A",
    shortCallWallOI: shortCallWallOI || "N/A",
    shortPutWallOI: shortPutWallOI || "N/A",
    weeklyExp: weeklyExp || "N/A",
    netGexPos: orNA(netAll.pos),
    netGexNeg: orNA(netAll.neg),
    gammaFlip: orNA(netAll.flip),
    gammaFlipNote: netAll.flipNote || "",
    netGexTotal: netAll.total === null ? "N/A" : netAll.total,
    stNetGexPos: orNA(netShort.pos),
    stNetGexNeg: orNA(netShort.neg),
    stGammaFlip: orNA(netShort.flip),
    stGammaFlipNote: netShort.flipNote || "",
    stNetGexTotal: netShort.total === null ? "N/A" : netShort.total,
    mondayOpen: mondayOpen ? mondayOpen.toFixed(2) : "N/A",
    mondayDate: mondayDate || "N/A",
  };

  // Expiration chips for the chain page: the nearest 6 plus up to 2 later monthlies (3rd Fridays),
  // so there is always a monthly to click even when daily expirations fill the near dates.
  const picked: string[] = expirations.slice(0, MAX_CHAIN_EXPIRATIONS - 2);
  for (const e of expirations.slice(MAX_CHAIN_EXPIRATIONS - 2)) {
    if (picked.length >= MAX_CHAIN_EXPIRATIONS) break;
    if (isMonthly(e)) picked.push(e);
  }
  for (const e of expirations) {
    if (picked.length >= MAX_CHAIN_EXPIRATIONS) break;
    if (!picked.includes(e)) picked.push(e);
  }
  picked.sort();
  const expInfos: ExpInfo[] = picked.map((e) => ({
    date: e,
    dte: Math.max(0, daysBetween(today, e)),
    tag: isMonthly(e) ? "Monthly" : e === weeklyExp ? "Weekly" : "",
  }));
  const keep = new Set(picked);

  return {
    source,
    asOf: new Date().toISOString(),
    payload,
    spot: livePrice,
    today,
    expirations: expInfos,
    allExpirations: expirations,
    hvl,
    chainContracts: contracts.filter((c) => keep.has(c.exp)),
  };
}

const bundleCache = makeTtlCache<WallsBundle>(CACHE_TTL_MS, 24);

// One cached bundle per symbol (15s). Both routes call this.
export function getWallsBundle(symbol: string) {
  return bundleCache(symbol, () => computeBundle(symbol));
}
