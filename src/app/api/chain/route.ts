import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol")?.toUpperCase() || "SPY";
  const apiKey = process.env.POLYGON_API_KEY;

  if (!apiKey) return NextResponse.json({ error: "No key" }, { status: 500 });

  try {
    const res = await fetch(`https://api.polygon.io/v3/snapshot/options/${symbol}?apiKey=${apiKey}&limit=250`);
    const data = await res.json();
    const contracts = data.results || [];

    const calls: any[] = [];
    const puts: any[] = [];

    for (const c of contracts) {
      const strike = c.details?.strike_price;
      const oi = c.open_interest || 0;
      const volume = c.day?.volume || 0;
      const type = (c.details?.contract_type || "").toLowerCase();

      if (!strike || oi === 0) continue;

      if (type === "call") calls.push({ strike, oi, volume });
      if (type === "put") puts.push({ strike, oi, volume });
    }

    calls.sort((a, b) => b.oi - a.oi);
    puts.sort((a, b) => b.oi - a.oi);

    return NextResponse.json({
      calls: calls.slice(0, 8),
      puts: puts.slice(0, 8),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}