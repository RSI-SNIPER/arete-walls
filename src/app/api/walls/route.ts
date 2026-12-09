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
    const spot = quoteData.results?.[0]?.c;

    if (!spot) {
      return NextResponse.json({ error: "No price data" }, { status: 404 });
    }

    const optionsRes = await fetch(
      `https://api.polygon.io/v3/snapshot/options/${symbol}?apiKey=${apiKey}&limit=250`
    );
    const optionsData = await optionsRes.json();
    const contracts = optionsData.results || [];

    if (contracts.length === 0) {
      return NextResponse.json({ error: "No options data" }, { status: 404 });
    }

    const callOI: Record<number, number> = {};
    const putOI: Record<number, number> = {};
    const volumeByStrike: Record<number, number> = {};

    for (const c of contracts) {
      const strike = c.details?.strike_price;
      const oi = c.open_interest || 0;
      const volume = c.day?.volume || 0;
      const type = (c.details?.contract_type || "").toLowerCase();

      if (!strike) continue;

      if (type === "call") callOI[strike] = (callOI[strike] || 0) + oi;
      if (type === "put") putOI[strike] = (putOI[strike] || 0) + oi;

      volumeByStrike[strike] = (volumeByStrike[strike] || 0) + volume;
    }

    // Call wall = highest call OI above spot
    let callWall = 0, maxCall = 0;
    for (const [s, oi] of Object.entries(callOI)) {
      const strike = parseFloat(s);
      if (strike > spot && oi > maxCall) {
        maxCall = oi;
        callWall = strike;
      }
    }

    // Put wall = highest put OI below spot
    let putWall = 0, maxPut = 0;
    for (const [s, oi] of Object.entries(putOI)) {
      const strike = parseFloat(s);
      if (strike < spot && oi > maxPut) {
        maxPut = oi;
        putWall = strike;
      }
    }

    // HVL = strike with highest volume
    let hvl = 0, maxVolume = 0;
    for (const [s, vol] of Object.entries(volumeByStrike)) {
      const strike = parseFloat(s);
      if (vol > maxVolume) {
        maxVolume = vol;
        hvl = strike;
      }
    }

    return NextResponse.json({
      symbol,
      spot: Number(spot).toFixed(2),
      callWall: callWall || null,
      callWallOI: maxCall || null,
      putWall: putWall || null,
      putWallOI: maxPut || null,
      hvl: hvl || null,
      hvlVolume: maxVolume || null,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Failed" }, { status: 500 });
  }
}