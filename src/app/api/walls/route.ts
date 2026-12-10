import { NextResponse } from "next/server";
import { CACHE_HEADERS, HttpError, NO_CACHE_HEADERS } from "@/lib/polygon";
import { getWallsBundle } from "@/lib/walls";
import { historyForBundle } from "@/lib/serverHistory";

// Give the function more time on Vercel (Hobby allows up to 60s).
export const maxDuration = 30;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = (searchParams.get("symbol") || "SPY").toUpperCase().replace(/[^A-Z.\-]/g, "");

  try {
    const bundle = await getWallsBundle(symbol);
    // Cached in memory for 60s per symbol, and by Vercel's CDN (s-maxage=60, stale-while-revalidate=120).
    // Shared wall history (anchor + change log) from Redis; null/absent if Redis is unavailable -> browser uses localStorage.
    const history = await historyForBundle(bundle);
    return NextResponse.json(
      { ...bundle.payload, asOf: bundle.asOf, ...(history ? { history, historySource: "server" } : {}) },
      { headers: CACHE_HEADERS }
    );
  } catch (e: unknown) {
    const status = e instanceof HttpError ? e.status : 500;
    const message = e instanceof Error ? e.message : "Failed";
    return NextResponse.json({ error: message || "Failed" }, { status, headers: NO_CACHE_HEADERS });
  }
}
