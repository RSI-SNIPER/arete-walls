"use client";

import { useState, useEffect } from "react";
import Link from "next/link";

export default function Home() {
  const [unlocked, setUnlocked] = useState(false);
  const [password, setPassword] = useState("");
  const [symbol, setSymbol] = useState("SPY");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (localStorage.getItem("arete_unlocked") === "true") {
      setUnlocked(true);
    }
  }, []);

  const handleUnlock = () => {
    if (password === "arete2026") {
      localStorage.setItem("arete_unlocked", "true");
      setUnlocked(true);
      setError("");
    } else {
      setError("Wrong password");
    }
  };

  const handleLock = () => {
    localStorage.removeItem("arete_unlocked");
    setUnlocked(false);
    setData(null);
  };

  const lookup = async () => {
    if (!symbol.trim()) return;
    setLoading(true);
    setError("");
    setData(null);
    try {
      const res = await fetch(`/api/walls?symbol=${symbol.trim().toUpperCase()}`);
      const json = await res.json();
      if (json.error) {
        setError(json.error);
      } else {
        setData(json);
      }
    } catch {
      setError("Failed to fetch");
    }
    setLoading(false);
  };

  if (!unlocked) {
    return (
      <div className="min-h-screen bg-[#0b0f19] flex items-center justify-center text-white">
        <div className="w-full max-w-sm space-y-4 p-6">
          <h1 className="text-2xl font-bold text-center">Arete Walls</h1>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
            placeholder="Password"
            className="w-full px-4 py-3 rounded-lg bg-[#1a1f2e] border border-gray-700 focus:outline-none focus:border-emerald-400"
            autoFocus
          />
          <button
            onClick={handleUnlock}
            className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 rounded-lg font-semibold"
          >
            Unlock
          </button>
          {error && <p className="text-red-400 text-sm text-center">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0b0f19] text-white">
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded bg-emerald-500 flex items-center justify-center font-bold text-black">A</div>
          <span className="font-semibold text-lg">Arete Walls</span>
        </div>
        <div className="flex items-center gap-6 text-sm">
          <Link href="/" className="text-emerald-400">Walls</Link>
          <Link href="/chain" className="text-gray-400 hover:text-white">Chain</Link>
        </div>
        <button onClick={handleLock} className="text-sm text-gray-400 hover:text-white">Lock</button>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-8">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold">Find Option Walls. Trade with Edge.</h1>
          <p className="text-gray-400 mt-2">Identify high open interest walls shaping price action.</p>
        </div>

        <div className="flex gap-3 max-w-xl mx-auto mb-10">
          <input
            value={symbol}
            onChange={(e) => setSymbol(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === "Enter" && lookup()}
            className="flex-1 px-4 py-3 rounded-lg bg-[#1a1f2e] border border-gray-700 focus:outline-none focus:border-emerald-400"
            placeholder="SPY"
          />
          <button
            onClick={lookup}
            disabled={loading}
            className="px-6 py-3 bg-emerald-500 hover:bg-emerald-600 rounded-lg font-semibold disabled:opacity-50"
          >
            {loading ? "Loading..." : "Look Up →"}
          </button>
        </div>

        {error && <p className="text-center text-red-400 mb-6">{error}</p>}

        {data && (
          <>
            <div className="grid grid-cols-3 gap-4 mb-6 text-center">
              <div>
                <div className="text-xs text-gray-400">UNDERLYING</div>
                <div className="text-2xl font-bold">{data.symbol}</div>
              </div>
              <div>
                <div className="text-xs text-gray-400">SPOT</div>
                <div className="text-2xl font-bold">{data.spot}</div>
              </div>
              <div>
                <div className="text-xs text-gray-400">REGIME</div>
                <div className="text-sm font-semibold text-emerald-400">INSIDE RANGE</div>
              </div>
            </div>

            {/* Four wall cards */}
            <div className="grid grid-cols-4 gap-4 mb-6">
              <div className="rounded-xl border border-cyan-500/40 bg-[#1a1f2e] p-4">
                <div className="text-xs text-cyan-400">CALL WALL</div>
                <div className="text-3xl font-bold mt-1">{data.callWall ?? "—"}</div>
                <div className="text-xs text-gray-400 mt-1">{data.callWallOI?.toLocaleString() || "—"} OI</div>
                <div className="text-xs text-gray-400">
                  {data.callWallDistance != null ? `${data.callWallDistance}% from spot` : ""}
                </div>
                <div className="text-xs text-cyan-300">Resistance</div>
              </div>

              <div className="rounded-xl border border-orange-500/40 bg-[#1a1f2e] p-4">
                <div className="text-xs text-orange-400">ST CALL WALL</div>
                <div className="text-3xl font-bold mt-1">{data.stCallWall ?? "—"}</div>
                <div className="text-xs text-gray-400 mt-1">{data.stCallWallOI?.toLocaleString() || "—"} OI</div>
                <div className="text-xs text-orange-300">Near resistance</div>
              </div>

              <div className="rounded-xl border border-orange-500/40 bg-[#1a1f2e] p-4">
                <div className="text-xs text-orange-400">ST PUT WALL</div>
                <div className="text-3xl font-bold mt-1">{data.stPutWall ?? "—"}</div>
                <div className="text-xs text-gray-400 mt-1">{data.stPutWallOI?.toLocaleString() || "—"} OI</div>
                <div className="text-xs text-orange-300">Near support</div>
              </div>

              <div className="rounded-xl border border-red-500/40 bg-[#1a1f2e] p-4">
                <div className="text-xs text-red-400">PUT WALL</div>
                <div className="text-3xl font-bold mt-1">{data.putWall ?? "—"}</div>
                <div className="text-xs text-gray-400 mt-1">{data.putWallOI?.toLocaleString() || "—"} OI</div>
                <div className="text-xs text-gray-400">
                  {data.putWallDistance != null ? `${data.putWallDistance}% from spot` : ""}
                </div>
                <div className="text-xs text-red-300">Support</div>
              </div>
            </div>

            {/* Gamma + HVL */}
            <div className="grid grid-cols-2 gap-4 mb-6">
              <div className="rounded-xl border border-purple-500/40 bg-[#1a1f2e] p-4">
                <div className="text-xs text-purple-400">GAMMA LEVEL</div>
                <div className="text-2xl font-bold mt-1">{data.gammaLevel ?? "—"}</div>
                <div className="text-xs text-gray-400 mt-1">{data.gammaOI?.toLocaleString() || "—"} OI</div>
              </div>

              <div className="rounded-xl border border-yellow-500/40 bg-[#1a1f2e] p-4">
                <div className="text-xs text-yellow-400">HVL</div>
                <div className="text-2xl font-bold text-yellow-300 mt-1">{data.hvl ?? "—"}</div>
                <div className="text-xs text-gray-400 mt-1">
                  {data.hvlVolume ? `${data.hvlVolume.toLocaleString()} vol` : "Highest volume strike"}
                </div>
              </div>
            </div>

            {/* Bottom bar - Expected Move + Max Pain */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl border border-slate-600 bg-[#1a1f2e] p-4 text-center">
                <div className="text-xs text-gray-400">DAILY EXPECTED MOVE</div>
                <div className="text-2xl font-bold text-white mt-1">
                  ±${data.expectedMoveDaily ?? "—"}
                </div>
              </div>
              <div className="rounded-xl border border-slate-600 bg-[#1a1f2e] p-4 text-center">
                <div className="text-xs text-gray-400">WEEKLY EXPECTED MOVE</div>
                <div className="text-2xl font-bold text-white mt-1">
                  ±${data.expectedMoveWeekly ?? "—"}
                </div>
              </div>
              <div className="rounded-xl border border-slate-600 bg-[#1a1f2e] p-4 text-center">
                <div className="text-xs text-gray-400">MAX PAIN</div>
                <div className="text-2xl font-bold text-white mt-1">
                  ${data.maxPain ?? "—"}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}