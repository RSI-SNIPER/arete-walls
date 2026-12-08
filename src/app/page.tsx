"use client";

import { useState, useEffect } from "react";

const PASSWORD = "arete2026"; // Change this to whatever you want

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
                <div className="text-xs text-zinc-500">SPDR S&P 500 ETF</div>
                <div className="text-5xl font-bold">{result.symbol}</div>
              </div>
              <div className="text-right">
                <div className="text-xs text-zinc-500">SPOT</div>
                <div className="text-4xl font-bold">{result.spot}</div>
              </div>
              <div className="text-right">
                <div className="text-xs text-zinc-500">REGIME</div>
                <div className="text-emerald-400 font-semibold text-sm">INSIDE ST RANGE</div>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <WallCard title="CALL WALL" value={result.callWall} pct="+2.31%" label="Resistance" border="border-cyan-500/40" />
              <WallCard title="ST CALL WALL" value="690.00" pct="+0.85%" label="Near resistance" border="border-orange-500/40" badge="FRONT WEEK" />
              <WallCard title="ST PUT WALL" value="675.00" pct="-1.34%" label="Near support" border="border-orange-500/40" badge="FRONT WEEK" />
              <WallCard title="PUT WALL" value={result.putWall} pct="-3.54%" label="Support" border="border-red-500/40" />
            </div>

            <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-6">
              <div className="grid md:grid-cols-3 gap-6">
                <div className="flex flex-col justify-center">
                  <div className="text-xs text-zinc-500 uppercase">Current Price</div>
                  <div className="text-5xl font-bold mt-1">${result.spot}</div>
                  <div className="text-xs text-zinc-500 mt-2">Last Updated: 4:15 PM ET</div>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
                  <div className="text-emerald-400 text-xs uppercase">Call Wall</div>
                  <div className="text-3xl font-bold text-emerald-400">${result.callWall}</div>
                  <div className="text-xs text-zinc-400 mt-1">Strength: <span className="text-emerald-400">Strong</span></div>
                  <div className="mt-3 h-20 bg-zinc-900 rounded flex items-end justify-around px-1">
                    {[35, 50, 65, 80, 100, 70, 50, 35].map((h, i) => (
                      <div key={i} className="w-3 bg-emerald-500 rounded-t" style={{ height: `${h}%` }} />
                    ))}
                  </div>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
                  <div className="text-red-400 text-xs uppercase">Put Wall</div>
                  <div className="text-3xl font-bold text-red-400">${result.putWall}</div>
                  <div className="text-xs text-zinc-400 mt-1">Strength: <span className="text-red-400">Strong</span></div>
                  <div className="mt-3 h-20 bg-zinc-900 rounded flex items-end justify-around px-1">
                    {[30, 45, 60, 80, 95, 75, 55, 40].map((h, i) => (
                      <div key={i} className="w-3 bg-red-500 rounded-t" style={{ height: `${h}%` }} />
                    ))}
                  </div>
                </div>
              </div>
              <div className="mt-8 relative h-14">
                <div className="absolute top-1/2 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 via-zinc-600 to-red-500 rounded"></div>
                <div className="absolute top-1/2 left-[18%] -translate-x-1/2 -translate-y-1/2 w-4 h-4 bg-emerald-400 rounded-full border-2 border-zinc-900"></div>
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 bg-white rounded-full border-2 border-zinc-900"></div>
                <div className="absolute top-1/2 left-[82%] -translate-x-1/2 -translate-y-1/2 w-4 h-4 bg-red-400 rounded-full border-2 border-zinc-900"></div>
              </div>
            </div>

            <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6">
              <div className="text-sm font-medium mb-8">LEVEL MAP</div>
              <div className="relative h-24">
                <div className="absolute top-1/2 left-4 right-4 h-px bg-zinc-700"></div>
                <MapDot left="8%" label="PW" value={result.putWall} color="bg-orange-400" />
                <MapDot left="28%" label="ST PW" value="675" color="bg-orange-300" />
                <MapDot left="50%" label="SPOT" value={result.spot} color="bg-white" />
                <MapDot left="72%" label="ST CW" value="690" color="bg-cyan-300" />
                <MapDot left="92%" label="CW" value={result.callWall} color="bg-cyan-400" />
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
      <div className="text-xs text-zinc-500 mt-2">{pct} from spot</div>
      <div className="text-xs text-zinc-400 mt-1">{label}</div>
    </div>
  );
}

function MapDot({ left, label, value, color }: any) {
  return (
    <div className="absolute top-1/2 -translate-y-1/2" style={{ left }}>
      <div className={`w-3.5 h-3.5 rounded-full ${color} border-2 border-zinc-900 -translate-x-1/2`}></div>
      <div className="absolute top-5 left-1/2 -translate-x-1/2 text-center whitespace-nowrap">
        <div className="text-[10px] text-zinc-400">{label}</div>
        <div className="text-xs font-medium">{value}</div>
      </div>
    </div>
  );
}