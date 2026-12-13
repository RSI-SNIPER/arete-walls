import { NextResponse } from "next/server";
import { fetchDailyBars } from "@/lib/dailyBars";
import { buildHistoryView, parseRange, rangeMondays, rangeSpan } from "@/lib/historyView";
import { addDays, NO_CACHE_HEADERS, nowET } from "@/lib/polygon";
import { readHistoryRange } from "@/lib/serverHistory";

// Wall History for one ticker. range=this_week | last_week | 1m (default this_week).
// Saved Upstash snapshots (walls:{SYMBOL}:{YYYY-MM-DD}) plus Massive/Polygon daily bars.
// Never fails the page: a missing snapshot or a missing bar is a blank, not an error.
export const maxDuration = 30;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = (searchParams.get("symbol") || "SPY").toUpperCase().replace(/[^A-Z.\-]/g, "");
  if (!symbol) {
    return NextResponse.json({ error: "Symbol required" }, { status: 400, headers: NO_CACHE_HEADERS });
  }
  const range = parseRange(searchParams.get("range"));
  try {
    const today = nowET().date;
    const mondays = rangeMondays(today, range);
    const { from, to } = rangeSpan(mondays);
    const fetchTo = to < today ? to : today;
    // A few sessions before the window so the weekly band can centre on the prior Friday close.
    const fetchFrom = addDays(from, -10);
    const [records, bars] = await Promise.all([
      readHistoryRange(symbol, from, to),
      fetchDailyBars(symbol, fetchFrom, fetchTo),
    ]);
    const view = buildHistoryView({ symbol, range, today, records, bars });
    const cache =
      range === "last_week"
        ? "public, s-maxage=300, stale-while-revalidate=600"
        : "public, s-maxage=60, stale-while-revalidate=120";
    return NextResponse.json(view, { headers: { "Cache-Control": cache } });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Failed";
    return NextResponse.json({ error: message || "Failed" }, { status: 500, headers: NO_CACHE_HEADERS });
  }
}
