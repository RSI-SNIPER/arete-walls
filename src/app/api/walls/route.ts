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
      return NextResponse.json({ error: "No options data" }, { status: 404 });
    }

    const callOI: Record<number, number> = {};
    const putOI: Record<number, number> = {};

    for (const c of contracts) {
      const details = c.details || {};
      const strike = details.strike_price;
      const oi = c.open_interest || 0;
      const type = (details.contract_type || "").toLowerCase();

      if (!strike || oi === 0) continue;

      if (type === "call") callOI[strike] = (callOI[strike] || 0) + oi;
      if (type === "put") putOI[strike] = (putOI[strike] || 0) + oi;
    }

    // Full walls
    let callWall = 0, maxCall = 0;
    for (const [s, oi] of Object.entries(callOI)) {
      const strike = parseFloat(s);
      if (strike > spot && oi > maxCall) { maxCall = oi; callWall = strike; }
    }

    let putWall = 0, maxPut = 0;
    for (const [s, oi] of Object.entries(putOI)) {
      const strike = parseFloat(s);
      if (strike < spot && oi > maxPut) { maxPut = oi; putWall = strike; }
    }

    // Short-term walls (nearest high OI within ~5% of spot)
    const range = spot * 0.05;
    let stCallWall = 0, maxStCall = 0;
    for (const [s, oi] of Object.entries(callOI)) {
      const strike = parseFloat(s);
      if (strike > spot && strike <= spot + range && oi > maxStCall) {
        maxStCall = oi; stCallWall = strike;
      }
    }

    let stPutWall = 0, maxStPut = 0;
    for (const [s, oi] of Object.entries(putOI)) {
      const strike = parseFloat(s);
      if (strike < spot && strike >= spot - range && oi > maxStPut) {
        maxStPut = oi; stPutWall = strike;
      }
    }

    return NextResponse.json({
      symbol,
      spot: Number(spot).toFixed(2),
      callWall: callWall || null,
      putWall: putWall || null,
      stCallWall: stCallWall || null,
      stPutWall: stPutWall || null,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Failed" }, { status: 500 });
  }
}