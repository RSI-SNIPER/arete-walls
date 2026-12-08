import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol")?.toUpperCase() || "SPY";

  try {
    const url = `https://cdn.cboe.com/api/global/delayed_quotes/options/${symbol}.json`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "application/json",
      },
    });

    if (!res.ok) {
      // Fallback sample data so the UI still works
      return NextResponse.json({
        symbol,
        spot: "450.25",
        callWall: "455",
        putWall: "445",
        note: "CBOE blocked — showing sample data",
      });
    }

    const json = await res.json();
    const options = json.data?.options || [];

    if (options.length === 0) {
      return NextResponse.json({ error: "No options data" }, { status: 404 });
    }

    const spot = json.data?.current_price || 0;

    const callOI: Record<number, number> = {};
    const putOI: Record<number, number> = {};

    for (const opt of options) {
      const match = opt.option?.match(/(\d{8})$/);
      const strikePrice = match ? parseInt(match[1]) / 1000 : 0;
      const oi = opt.open_interest || 0;
      const isCall = (opt.option || "").includes("C");

      if (isCall) {
        callOI[strikePrice] = (callOI[strikePrice] || 0) + oi;
      } else {
        putOI[strikePrice] = (putOI[strikePrice] || 0) + oi;
      }
    }

    let callWall = 0;
    let maxCallOI = 0;
    for (const [strikeStr, oi] of Object.entries(callOI)) {
      const strike = parseFloat(strikeStr);
      if (strike > spot && oi > maxCallOI) {
        maxCallOI = oi;
        callWall = strike;
      }
    }

    let putWall = 0;
    let maxPutOI = 0;
    for (const [strikeStr, oi] of Object.entries(putOI)) {
      const strike = parseFloat(strikeStr);
      if (strike < spot && oi > maxPutOI) {
        maxPutOI = oi;
        putWall = strike;
      }
    }

    return NextResponse.json({
      symbol,
      spot: Number(spot).toFixed(2),
      callWall: callWall || "N/A",
      putWall: putWall || "N/A",
    });
  } catch (e: any) {
    return NextResponse.json({
      symbol,
      spot: "450.25",
      callWall: "455",
      putWall: "445",
      note: "Error — showing sample data",
    });
  }
}