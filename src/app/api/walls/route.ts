import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol")?.toUpperCase() || "SPY";
  const apiKey = process.env.POLYGON_API_KEY;

  if (!apiKey) {
    return NextResponse.json({ error: "API key missing" }, { status: 500 });
  }

  try {
    // Spot price
    const quoteRes = await fetch(
      `https://api.polygon.io/v2/aggs/ticker/${symbol}/prev?apiKey=${apiKey}`
    );
    const quoteData = await quoteRes.json();
    const spot = quoteData.results?.[0]?.c || 0;

    // Full options chain snapshot
    const optionsRes = await fetch(
      `https://api.polygon.io/v3/snapshot/options/${symbol}?limit=250&apiKey=${apiKey}`
    );
    const optionsData = await optionsRes.json();
    const contracts = optionsData.results || [];

    if (contracts.length === 0) {
      return NextResponse.json({ error: "No options data" }, { status: 404 });
    }

    // Group by strike
    const strikes: Record<number, {
      callOI: number;
      putOI: number;
      callVol: number;
      putVol: number;
      expirations: Set<string>;
    }> = {};

    const expirationOI: Record<string, { call: number; put: number }> = {};

    for (const c of contracts) {
      const details = c.details || {};
      const strike = details.strike_price;
      const exp = details.expiration_date;
      const oi = c.open_interest || 0;
      const vol = c.day?.volume || 0;
      const type = details.contract_type;

      if (!strike) continue;

      if (!strikes[strike]) {
        strikes[strike] = { callOI: 0, putOI: 0, callVol: 0, putVol: 0, expirations: new Set() };
      }

      if (type === "call") {
        strikes[strike].callOI += oi;
        strikes[strike].callVol += vol;
      } else if (type === "put") {
        strikes[strike].putOI += oi;
        strikes[strike].putVol += vol;
      }

      if (exp) strikes[strike].expirations.add(exp);

      if (exp) {
        if (!expirationOI[exp]) expirationOI[exp] = { call: 0, put: 0 };
        if (type === "call") expirationOI[exp].call += oi;
        else if (type === "put") expirationOI[exp].put += oi;
      }
    }

    // Find nearest expiration
    const today = new Date().toISOString().split("T")[0];
    const sortedExps = Object.keys(expirationOI).sort();
    const nearestExp = sortedExps.find(e => e >= today) || sortedExps[0];

    // Call Wall = highest call OI above spot
    let callWall = 0, maxCallOI = 0;
    // Put Wall = highest put OI below spot
    let putWall = 0, maxPutOI = 0;
    // HVL = highest total volume strike
    let hvl = 0, maxVol = 0;
    // Gamma Level = highest combined OI near spot (±8%)
    let gammaLevel = 0, maxGammaOI = 0;
    // ST Call / ST Put = highest OI in nearest expiration
    let stCallWall = 0, maxSTCall = 0;
    let stPutWall = 0, maxSTPut = 0;

    const nearSpotRange = spot * 0.08;

    for (const [strikeStr, data] of Object.entries(strikes)) {
      const strike = parseFloat(strikeStr);
      const totalVol = data.callVol + data.putVol;
      const totalOI = data.callOI + data.putOI;

      if (strike > spot && data.callOI > maxCallOI) {
        maxCallOI = data.callOI;
        callWall = strike;
      }

      if (strike < spot && data.putOI > maxPutOI) {
        maxPutOI = data.putOI;
        putWall = strike;
      }

      if (totalVol > maxVol) {
        maxVol = totalVol;
        hvl = strike;
      }

      if (Math.abs(strike - spot) <= nearSpotRange && totalOI > maxGammaOI) {
        maxGammaOI = totalOI;
        gammaLevel = strike;
      }

      // Short-term = only contracts in nearest expiration
      if (data.expirations.has(nearestExp)) {
        if (strike > spot && data.callOI > maxSTCall) {
          maxSTCall = data.callOI;
          stCallWall = strike;
        }
        if (strike < spot && data.putOI > maxSTPut) {
          maxSTPut = data.putOI;
          stPutWall = strike;
        }
      }
    }

    return NextResponse.json({
      symbol,
      spot: Number(spot).toFixed(2),
      callWall: callWall || null,
      callWallOI: maxCallOI || null,
      putWall: putWall || null,
      putWallOI: maxPutOI || null,
      stCallWall: stCallWall || null,
      stCallWallOI: maxSTCall || null,
      stPutWall: stPutWall || null,
      stPutWallOI: maxSTPut || null,
      gammaLevel: gammaLevel || null,
      gammaOI: maxGammaOI || null,
      hvl: hvl || null,
      hvlVolume: maxVol || null,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Failed" }, { status: 500 });
  }
}