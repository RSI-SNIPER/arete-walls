import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol")?.toUpperCase() || "SPY";
  const apiKey = process.env.POLYGON_API_KEY;

  if (!apiKey) {
    return NextResponse.json({ error: "API key missing" }, { status: 500 });
  }

  try {
    const quoteRes = await fetch(
      `https://api.polygon.io/v2/aggs/ticker/${symbol}/prev?apiKey=${apiKey}`
    );
    const quoteData = await quoteRes.json();
    const spot = quoteData.results?.[0]?.c || 0;

    const optionsRes = await fetch(
      `https://api.polygon.io/v3/snapshot/options/${symbol}?apiKey=${apiKey}&limit=250`
    );
    const optionsData = await optionsRes.json();
    const contracts = optionsData.results || [];

    if (contracts.length === 0) {
      return NextResponse.json({ error: "No options data", symbol, spot }, { status: 404 });
    }

    const callOI: Record<number, number> = {};
    const putOI: Record<number, number> = {};

    for (const c of contracts) {
      const details = c.details || {};
      const strike = details.strike_price;
      const oi = c.open_interest || 0;
      const type = (details.contract_type || "").toLowerCase();

      if (!strike || oi === 0) continue;

      if (type === "call") {
        callOI[strike] = (callOI[strike] || 0) + oi;
      } else if (type === "put") {
        putOI[strike] = (putOI[strike] || 0) + oi;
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
      callWall: callWall || null,
      putWall: putWall || null,
      contractsFound: contracts.length,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Failed" }, { status: 500 });
  }
}