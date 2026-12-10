import { NextResponse } from "next/server";
import { CACHE_HEADERS, HttpError, NO_CACHE_HEADERS } from "@/lib/polygon";
import { historyForBundle } from "@/lib/serverHistory";
import { basisFor, getWalls, getWallsBundle, gammaLevelOf, maxPainOf, type Slim } from "@/lib/walls";

export const maxDuration = 30;

type Side = {
  oi: number;
  volume: number;
  iv: number | null; // decimal, e.g. 0.2143
  gamma: number | null;
  gex: number; // gamma * OI * 100 * spot, dollars
  bid: number | null;
  ask: number | null;
};

const emptySide = (): Side => ({ oi: 0, volume: 0, iv: null, gamma: null, gex: 0, bid: null, ask: null });
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const orNull = (n: number) => (n ? n : null);

// GET /api/chain?symbol=SPY&exp=2026-12-11&n=15   (n = strikes each side of spot, default 15, max 60)
//   or  ...&lo=700&hi=740                          (explicit strike range, overrides n)
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = (searchParams.get("symbol") || "SPY").toUpperCase().replace(/[^A-Z.\-]/g, "");
  const expParam = (searchParams.get("exp") || "").trim();
  const nParam = parseInt(searchParams.get("n") || "15", 10);
  const n = Math.min(60, Math.max(1, Number.isFinite(nParam) ? nParam : 15));
  const lo = parseFloat(searchParams.get("lo") || "");
  const hi = parseFloat(searchParams.get("hi") || "");

  try {
    // Same cached full-chain fetch that /api/walls uses: no extra Polygon calls for this page.
    const bundle = await getWallsBundle(symbol);
    const spot = bundle.spot;
    const expirations = bundle.expirations;

    // Default = nearest live expiration (today's is skipped after the 4pm ET close, same as /api/walls)
    let selected = expirations[0]?.date;
    if (expParam) {
      if (!expirations.some((e) => e.date === expParam)) {
        throw new HttpError(404, `Expiration ${expParam} not available for ${symbol}`);
      }
      selected = expParam;
    }
    if (!selected) throw new HttpError(404, "No options data");
    const isNearest = selected === expirations[0].date;

    const list: Slim[] = bundle.chainContracts.filter((c) => c.exp === selected);

    // Strike window
    const allStrikes = Array.from(new Set(list.map((c) => c.k).filter(Boolean))).sort((a, b) => a - b);
    let strikes: number[];
    if (Number.isFinite(lo) || Number.isFinite(hi)) {
      strikes = allStrikes.filter((k) => (!Number.isFinite(lo) || k >= lo) && (!Number.isFinite(hi) || k <= hi));
    } else {
      let ci = 0;
      for (let i = 0; i < allStrikes.length; i++) {
        if (Math.abs(allStrikes[i] - spot) < Math.abs(allStrikes[ci] - spot)) ci = i;
      }
      strikes = allStrikes.slice(Math.max(0, ci - n), ci + n + 1);
    }

    const byStrike = new Map<number, { call: Side; put: Side }>();
    for (const k of strikes) byStrike.set(k, { call: emptySide(), put: emptySide() });
    for (const c of list) {
      const row = byStrike.get(c.k);
      if (!row) continue;
      const side = c.type === "call" ? row.call : c.type === "put" ? row.put : null;
      if (!side) continue;
      side.oi += c.oi;
      side.volume += c.vol;
      side.iv = c.iv && c.iv > 0 && c.iv <= 5 ? round(c.iv, 4) : null; // drop Polygon placeholder IVs
      side.gamma = c.gamma ? round(c.gamma, 6) : null;
      side.gex = Math.round(c.gamma * c.oi * 100 * spot);
      side.bid = c.bid;
      side.ask = c.ask;
    }
    const rows = strikes.map((k) => ({ strike: k, call: byStrike.get(k)!.call, put: byStrike.get(k)!.put }));

    // Wall markers. callWall / putWall / hvl are all-expiration (same numbers as /api/walls);
    // the ST* / gammaLevel / maxPain markers are for the selected expiration
    // (for the nearest expiration they equal /api/walls' ST Call/Put Wall, Gamma Level, Max Pain).
    const p = bundle.payload;
    const numOrNull = (v: unknown) => (typeof v === "number" && v > 0 ? v : null);
    const basis = basisFor(list);
    const expWalls = getWalls(list, basis, spot);
    const walls = {
      callWall: numOrNull(p.callWall),
      putWall: numOrNull(p.putWall),
      hvl: numOrNull(p.hvl),
      shortCallWall: orNull(expWalls.callWall),
      shortPutWall: orNull(expWalls.putWall),
      gammaLevel: orNull(gammaLevelOf(list, basis, spot)),
      maxPain: orNull(maxPainOf(list)),
      scope: isNearest ? "nearest" : "selected", // "ST" markers = nearest expiration, else the selected one
    };

    // Shared wall history (anchor + change log), written right after the walls are computed.
    const history = await historyForBundle(bundle);

    return NextResponse.json(
      {
        symbol,
        source: bundle.source,
        spot: round(spot, 2),
        asOf: bundle.asOf,
        expirations,
        exp: selected,
        isNearest,
        scoreBasis: basis,
        strikeCount: rows.length,
        walls,
        rows,
        ...(history ? { history, historySource: "server" } : {}),
      },
      { headers: CACHE_HEADERS }
    );
  } catch (e: unknown) {
    const status = e instanceof HttpError ? e.status : 500;
    const message = e instanceof Error ? e.message : "Failed";
    return NextResponse.json({ error: message || "Failed" }, { status, headers: NO_CACHE_HEADERS });
  }
}
