"use client";

import { useState, useEffect } from "react";

const PASSWORD = "arete2026";

export default function Home() {
  const [unlocked, setUnlocked] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [symbol, setSymbol] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [lookupError, setLookupError] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined" && localStorage.getItem("arete_unlocked") === "true") {
      setUnlocked(true);
    }
  }, []);

  function handleUnlock() {
    if (input === PASSWORD) {
      setUnlocked(true);
      localStorage.setItem("arete_unlocked", "true");
      setError("");
    } else {
      setError("Wrong password");
    }
  }

  async function lookup() {
    if (!symbol.trim()) return;
    setLoading(true);
    setLookupError("");
    setResult(null);

    try {
      const res = await fetch(`/api/walls?symbol=${symbol.trim().toUpperCase()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setResult(data);
    } catch (e: any) {
      setLookupError(e.message || "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  if (!unlocked) {
    return (
      <div className="min-h-screen bg-[#0b0f19] text-white flex items-center justify-center">
        <div className="w-full max-w-sm text-center">
          <div className="w-12 h-12 bg-emerald-500 rounded-xl flex items-center justify-center text-black font-bold text-2xl mx-auto mb-6">A</div>
          <h1 className="text-2xl font-bold mb-2">Arete Walls</h1>
          <p className="text-zinc-400 text-sm mb-6">Enter the access code</p>
          <input
            type="password"
            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-center focus:outline-none focus:border-emerald-500"
            placeholder="Password"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
          />
          {error && <p className="text-red-400 text-sm mt-3">{error}</p>}
          <button
            onClick={handleUnlock}
            className="mt-4 w-full bg-emerald-500 hover:bg-emerald-400 text-black font-semibold py-3 rounded-xl"
          >
            Unlock
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0b0f19] text-white">
      <header className="border-b border-zinc-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center text-black font-bold">A</div>
          <div className="text-xl font-semibold">Arete Walls</div>
        </div>
        <button
          onClick={() => {
            localStorage.removeItem("arete_unlocked");
            setUnlocked(false);
          }}
          className="text-xs text-zinc-500 hover:text-white"
        >
          Lock
        </button>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-10">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold">Find Option Walls. Trade with Edge.</h1>
          <p className="text-zinc-400 mt-2">Identify high open interest walls shaping price action.</p>
        </div>

        <div className="flex gap-3 max-w-2xl mx-auto mb-10">
          <input
            className="flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-5 py-4 text-lg focus:outline-none focus:border-emerald-500"
            placeholder="Enter symbol (e.g. SPY, AAPL, NVDA)"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === "Enter" && lookup()}
          />
          <button
            onClick={lookup}
            disabled={loading}
            className="bg-emerald-500 hover:bg-emerald-400 text-black font-semibold px-8 rounded-xl disabled:opacity-50"
          >
            {loading ? "..." : "Look Up →"}
          </button>
        </div>

        {lookupError && <div className="text-center text-red-400 mb-6">{lookupError}</div>}

        {result && (
          <div className="space-y-6">
            <div className="flex items-end justify-between px-2">
              <div>
                <div className="text-xs text-zinc-500">UNDERLYING</div>
                <div className="text-5xl font-bold">{result.symbol}</div>
              </div>
              <div className="text-right">
                <div className="text-xs text-zinc-500">SPOT</div>
                <div className="text-4xl font-bold">{result.spot}</div>
              </div>
              <div className="text-right">
                <div className="text-xs text-zinc-500">REGIME</div>
                <div className="text-emerald-400 font-semibold text-sm">INSIDE RANGE</div>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <WallCard title="CALL WALL" value={result.callWall || "—"} pct={result.callWall ? `${(((result.callWall - result.spot) / result.spot) * 100).toFixed(2)}%` : ""} label="Resistance" border="border-cyan-500/40" />
              <WallCard title="ST CALL WALL" value={result.stCallWall || "—"} pct={result.stCallWall ? `${(((result.stCallWall - result.spot) / result.spot) * 100).toFixed(2)}%` : ""} label="Near resistance" border="border-orange-500/40" badge="FRONT" />
              <WallCard title="ST PUT WALL" value={result.stPutWall || "—"} pct={result.stPutWall ? `${(((result.stPutWall - result.spot) / result.spot) * 100).toFixed(2)}%` : ""} label="Near support" border="border-orange-500/40" badge="FRONT" />
              <WallCard title="PUT WALL" value={result.putWall || "—"} pct={result.putWall ? `${(((result.putWall - result.spot) / result.spot) * 100).toFixed(2)}%` : ""} label="Support" border="border-red-500/40" />
            </div>

            <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-6">
              <div className="grid md:grid-cols-3 gap-6">
                <div className="flex flex-col justify-center">
                  <div className="text-xs text-zinc-500 uppercase">Current Price</div>
                  <div className="text-5xl font-bold mt-1">${result.spot}</div>
                  <div className="text-xs text-zinc-500 mt-2">Live from Polygon</div>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
                  <div className="text-emerald-400 text-xs uppercase">Call Wall</div>
                  <div className="text-3xl font-bold text-emerald-400">${result.callWall || "—"}</div>
                  <div className="text-xs text-zinc-400 mt-1">Highest OI above spot</div>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
                  <div className="text-red-400 text-xs uppercase">Put Wall</div>
                  <div className="text-3xl font-bold text-red-400">${result.putWall || "—"}</div>
                  <div className="text-xs text-zinc-400 mt-1">Highest OI below spot</div>
                </div>
              </div>

              <div className="mt-8 relative h-16">
                <div className="absolute top-1/2 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 via-zinc-600 to-red-500 rounded"></div>
                {result.putWall && (
                  <div className="absolute top-1/2 -translate-y-1/2" style={{ left: "15%" }}>
                    <div className="w-4 h-4 bg-red-400 rounded-full border-2 border-zinc-900"></div>
                    <div className="absolute top-5 left-1/2 -translate-x-1/2 text-xs text-center whitespace-nowrap">
                      <div className="text-zinc-400">PW</div>
                      <div>{result.putWall}</div>
                    </div>
                  </div>
                )}
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 bg-white rounded-full border-2 border-zinc-900"></div>
                <div className="absolute top-6 left-1/2 -translate-x-1/2 text-xs text-center">
                  <div className="text-zinc-400">SPOT</div>
                  <div>{result.spot}</div>
                </div>
                {result.callWall && (
                  <div className="absolute top-1/2 -translate-y-1/2" style={{ left: "85%" }}>
                    <div className="w-4 h-4 bg-emerald-400 rounded-full border-2 border-zinc-900"></div>
                    <div className="absolute top-5 left-1/2 -translate-x-1/2 text-xs text-center whitespace-nowrap">
                      <div className="text-zinc-400">CW</div>
                      <div>{result.callWall}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function WallCard({ title, value, pct, label, border, badge }: any) {
  return (
    <div className={`bg-zinc-900 border ${border} rounded-2xl p-5`}>
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs text-zinc-400 uppercase tracking-wider">{title}</div>
        {badge && <span className="text-[10px] bg-zinc-800 px-2 py-0.5 rounded text-zinc-400">{badge}</span>}
      </div>
      <div className="text-3xl font-bold">{value}</div>
      {pct && <div className="text-xs text-zinc-500 mt-2">{pct} from spot</div>}
      <div className="text-xs text-zinc-400 mt-1">{label}</div>
    </div>
  );
}