import { NextResponse } from "next/server";

// Give the function more time on Vercel (Hobby allows up to 60s).
export const maxDuration = 30;

const MAX_PAGES_PER_WINDOW = 15; // safety cap per expiration window (250 contracts per page)
const STRIKE_BAND = 0.2; // +/- 20% around previous close
const MAX_DAYS_OUT = 90; // only look at expirations within ~90 days
const MIN_GAMMA_COVERAGE = 0.5; // use gamma only if >=50% of open interest has a gamma value

/* eslint-disable @typescript-eslint/no-explicit-any */

function ymd(d: Date) {
  return d.toISOString().slice(0, 10);
}

// Today's date and time in New York (market time)
function nowET() {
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

function addDays(dateStr: string, days: number) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return ymd(d);
}

// Day of week for a YYYY-MM-DD date: 0 = Sunday ... 6 = Saturday
function dow(dateStr: string) {
  return new Date(dateStr + "T00:00:00Z").getUTCDay();
}

// Fetch one expiration window of the chain, following next_url until done
async function fetchWindow(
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

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = (searchParams.get("symbol") || "SPY").toUpperCase().replace(/[^A-Z.\-]/g, "");
  const apiKey = process.env.POLYGON_API_KEY;

  if (!apiKey) {
    return NextResponse.json({ error: "API key missing" }, { status: 500 });
  }

  try {
    // Previous close (4pm spot) + live price, fetched together
    const [prevRes, quoteRes] = await Promise.all([
      fetch(`https://api.polygon.io/v2/aggs/ticker/${symbol}/prev?adjusted=true&apiKey=${apiKey}`, { cache: "no-store" }),
      fetch(`https://api.polygon.io/v2/snapshot/locale/us/markets/stocks/tickers/${symbol}?apiKey=${apiKey}`, { cache: "no-store" }),
    ]);
    const prevData: any = await prevRes.json();
    const quoteData: any = await quoteRes.json();

    const prevClose: number = prevData.results?.[0]?.c || 0;
    const ticker = quoteData.ticker || {};
    const livePrice: number =
      ticker.lastTrade?.p || ticker.min?.c || ticker.prevDay?.c || prevClose || 0;

    if (!livePrice) {
      return NextResponse.json({ error: `No price data for ${symbol}` }, { status: 404 });
    }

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
    let contracts: any[] = results.flatMap((r) => r.contracts);
    const pagesFetched = results.reduce((n, r) => n + r.pages, 0);
    const truncated = results.some((r) => r.truncated);

    // After the 4pm ET close, today's expiration is finished: skip it so the
    // "shortest expiration" is the next live one.
    const afterClose = now.minutes >= 16 * 60;
    if (afterClose) {
      contracts = contracts.filter((c) => c.details?.expiration_date !== today);
    }

    if (contracts.length === 0) {
      return NextResponse.json({ error: "No options data" }, { status: 404 });
    }

    // Group by expiration
    const byExp: Record<string, any[]> = {};
    for (const c of contracts) {
      const exp = c.details?.expiration_date;
      if (!exp) continue;
      (byExp[exp] ||= []).push(c);
    }
    const expirations = Object.keys(byExp).sort();
    const shortestExp = expirations[0];
    const shortContracts = byExp[shortestExp] || [];
    const odteIsToday = shortestExp === today;

    // Weekly expiration: the Friday that ends the current week.
    // After Friday's 4pm ET close (and on weekends) use next week's Friday.
    const todayDow = dow(today); // 0 Sun ... 5 Fri, 6 Sat
    let daysToFriday = (5 - todayDow + 7) % 7;
    const fridayDone = (todayDow === 5 && afterClose) || todayDow === 6 || todayDow === 0;
    if (fridayDone) daysToFriday += 7;
    const weekFriday = addDays(today, daysToFriday);
    const weekMonday = addDays(weekFriday, -4);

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

    // Monday (or first trading day of the week) regular-session open, from daily bars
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

    // Gamma per contract. Polygon often leaves gamma empty on one side (usually the
    // in-the-money one). Call and put gamma at the same strike/expiration are the same,
    // so fill the gap from the other side.
    const gammaByKey: Record<string, number> = {};
    for (const c of contracts) {
      const g = c.greeks?.gamma || 0;
      if (g > 0) gammaByKey[`${c.details?.expiration_date}|${c.details?.strike_price}`] = g;
    }
    const gammaOf = (c: any): number =>
      c.greeks?.gamma || gammaByKey[`${c.details?.expiration_date}|${c.details?.strike_price}`] || 0;

    // Choose the score basis for a set of contracts: gamma notional if most of the
    // open interest has gamma, otherwise plain open interest.
    function basisFor(list: any[]): "gamma" | "oi" {
      let oiAll = 0, oiGamma = 0;
      for (const c of list) {
        const oi = c.open_interest || 0;
        oiAll += oi;
        if (gammaOf(c) > 0) oiGamma += oi;
      }
      return oiAll > 0 && oiGamma / oiAll >= MIN_GAMMA_COVERAGE ? "gamma" : "oi";
    }

    const scoreOf = (c: any, basis: "gamma" | "oi") => {
      const oi = c.open_interest || 0;
      if (!oi) return 0;
      return basis === "gamma" ? gammaOf(c) * oi * 100 * livePrice : oi; // gamma notional in dollars
    };

    // Call wall = top call strike above spot, put wall = top put strike below spot
    function getWalls(list: any[], basis: "gamma" | "oi") {
      const callScore: Record<number, number> = {};
      const putScore: Record<number, number> = {};
      for (const c of list) {
        const strike = c.details?.strike_price;
        const type = c.details?.contract_type;
        const score = scoreOf(c, basis);
        if (!strike || !score) continue;
        if (type === "call") callScore[strike] = (callScore[strike] || 0) + score;
        else if (type === "put") putScore[strike] = (putScore[strike] || 0) + score;
      }
      let callWall = 0, maxCall = 0, putWall = 0, maxPut = 0;
      for (const [s, v] of Object.entries(callScore)) {
        const k = parseFloat(s);
        if (k > livePrice && v > maxCall) { maxCall = v; callWall = k; }
      }
      for (const [s, v] of Object.entries(putScore)) {
        const k = parseFloat(s);
        if (k < livePrice && v > maxPut) { maxPut = v; putWall = k; }
      }
      return { callWall, putWall };
    }

    const scoreBasis = basisFor(contracts);
    const shortScoreBasis = basisFor(shortContracts);
    const shortDated = getWalls(shortContracts, shortScoreBasis);
    const total = getWalls(contracts, scoreBasis);

    // 0DTE gamma wall: strike with the largest combined call+put score on the shortest expiration
    const odteTotals: Record<number, number> = {};
    for (const c of shortContracts) {
      const strike = c.details?.strike_price;
      const score = scoreOf(c, shortScoreBasis);
      if (!strike || !score) continue;
      odteTotals[strike] = (odteTotals[strike] || 0) + score;
    }
    let odteWall = 0, maxOdte = 0;
    for (const [s, v] of Object.entries(odteTotals)) {
      if (v > maxOdte) { maxOdte = v; odteWall = parseFloat(s); }
    }

    // Daily move: strike closest to previous close on the closest expiration,
    // average of that strike's call IV and put IV (already decimal).
    // Ignore junk IVs (Polygon sometimes returns placeholders like 20).
    const validIV = (v: any) => (typeof v === "number" && v > 0 && v <= 5 ? v : 0);
    let dailyMove = 0;
    let atmStrike = 0;
    if (prevClose > 0) {
      let best = Infinity;
      for (const c of shortContracts) {
        const k = c.details?.strike_price;
        if (!k || !validIV(c.implied_volatility)) continue;
        const dist = Math.abs(k - prevClose);
        if (dist < best) { best = dist; atmStrike = k; }
      }
      const atRows = shortContracts.filter((c) => c.details?.strike_price === atmStrike);
      const callIV = validIV(atRows.find((c) => c.details?.contract_type === "call" && validIV(c.implied_volatility))?.implied_volatility);
      const putIV = validIV(atRows.find((c) => c.details?.contract_type === "put" && validIV(c.implied_volatility))?.implied_volatility);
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
      const strike = c.details?.strike_price;
      const oi = c.open_interest || 0;
      if (!strike) continue;
      totalOI[strike] = (totalOI[strike] || 0) + oi;
    }
    let hvl = 0, maxOI = 0;
    for (const [s, oi] of Object.entries(totalOI)) {
      if (oi > maxOI) { maxOI = oi; hvl = parseFloat(s); }
    }

    // Max pain on the nearest expiration
    const strikesSet = new Set<number>();
    for (const c of shortContracts) {
      if (c.details?.strike_price) strikesSet.add(c.details.strike_price);
    }
    const candidates = Array.from(strikesSet).sort((a, b) => a - b);
    let maxPain = 0, minPain = Infinity;
    for (const K of candidates) {
      let pain = 0;
      for (const c of shortContracts) {
        const strike = c.details?.strike_price;
        const oi = c.open_interest || 0;
        if (!strike || !oi) continue;
        if (c.details?.contract_type === "call") pain += oi * Math.max(0, K - strike) * 100;
        else if (c.details?.contract_type === "put") pain += oi * Math.max(0, strike - K) * 100;
      }
      if (pain < minPain) { minPain = pain; maxPain = K; }
    }
    if (!shortContracts.some((c) => (c.open_interest || 0) > 0)) maxPain = 0; // no OI data

    // Open interest at each wall strike (call OI for call walls, put OI for put walls),
    // over the same expirations used for that wall.
    const oiAt = (list: any[], strike: number, type: "call" | "put") => {
      if (!strike) return 0;
      let sum = 0;
      for (const c of list) {
        if (c.details?.strike_price === strike && c.details?.contract_type === type) {
          sum += c.open_interest || 0;
        }
      }
      return sum;
    };
    const callWallOI = oiAt(contracts, total.callWall, "call");
    const putWallOI = oiAt(contracts, total.putWall, "put");
    const shortCallWallOI = oiAt(shortContracts, shortDated.callWall, "call");
    const shortPutWallOI = oiAt(shortContracts, shortDated.putWall, "put");

    return NextResponse.json({
      symbol,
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
      mondayOpen: mondayOpen ? mondayOpen.toFixed(2) : "N/A",
      mondayDate: mondayDate || "N/A",
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Failed" }, { status: 500 });
  }
}