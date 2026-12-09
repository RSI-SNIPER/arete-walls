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
    let atmIV = 0;
    let ivCount = 0;

    for (const c of contracts) {
      const strike = c.details?.strike_price;
      const oi = c.open_interest || 0;
      const volume = c.day?.volume || 0;
      const type = (c.details?.contract_type || "").toLowerCase();
      const iv = c.implied_volatility || 0;

      if (!strike) continue;

      if (type === "call") callOI[strike] = (callOI[strike] || 0) + oi;
      if (type === "put") putOI[strike] = (putOI[strike] || 0) + oi;
      volumeByStrike[strike] = (volumeByStrike[strike] || 0) + volume;

      // Collect near-ATM IV for expected move
      if (iv > 0 && Math.abs(strike - spot) / spot < 0.03) {
        atmIV += iv;
        ivCount++;
      }
    }

    const avgIV = ivCount > 0 ? atmIV / ivCount : 0.16; // fallback ~16%

    // Call wall
    let callWall = 0, maxCall = 0;
    for (const [s, oi] of Object.entries(callOI)) {
      const strike = parseFloat(s);
      if (strike > spot && oi > maxCall) {
        maxCall = oi;
        callWall = strike;
      }
    }

    // Put wall
    let putWall = 0, maxPut = 0;
    for (const [s, oi] of Object.entries(putOI)) {
      const strike = parseFloat(s);
      if (strike < spot && oi > maxPut) {
        maxPut = oi;
        putWall = strike;
      }
    }

    // HVL
    let hvl = 0, maxVolume = 0;
    for (const [s, vol] of Object.entries(volumeByStrike)) {
      if (vol > maxVolume) {
        maxVolume = vol;
        hvl = parseFloat(s);
      }
    }

    // Max Pain
    const allStrikes = [...new Set([...Object.keys(callOI), ...Object.keys(putOI)])].map(Number).sort((a, b) => a - b);
    let maxPain = spot;
    let minPain = Infinity;

    for (const settle of allStrikes) {
      let pain = 0;
      for (const [s, oi] of Object.entries(callOI)) {
        const strike = parseFloat(s);
        if (settle > strike) pain += (settle - strike) * oi;
      }
      for (const [s, oi] of Object.entries(putOI)) {
        const strike = parseFloat(s);
        if (settle < strike) pain += (strike - settle) * oi;
      }
      if (pain < minPain) {
        minPain = pain;
        maxPain = settle;
      }
    }

    // Expected moves
    const dailyMove = spot * avgIV * Math.sqrt(1 / 365);
    const weeklyMove = spot * avgIV * Math.sqrt(7 / 365);

    const callDist = callWall ? ((callWall - spot) / spot * 100) : null;
    const putDist = putWall ? ((putWall - spot) / spot * 100) : null;

    return NextResponse.json({
      symbol,
      spot: Number(spot).toFixed(2),
      callWall: callWall || null,
      callWallOI: maxCall || null,
      callWallDistance: callDist ? Number(callDist.toFixed(2)) : null,
      putWall: putWall || null,
      putWallOI: maxPut || null,
      putWallDistance: putDist ? Number(putDist.toFixed(2)) : null,
      hvl: hvl || null,
      hvlVolume: maxVolume || null,
      maxPain: Math.round(maxPain),
      expectedMoveDaily: Number(dailyMove.toFixed(2)),
      expectedMoveWeekly: Number(weeklyMove.toFixed(2)),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Failed" }, { status: 500 });
  }
}