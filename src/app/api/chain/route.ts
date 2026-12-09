"use client";

import { useState, useEffect } from "react";
import Link from "next/link";

const PASSWORD = "arete2026";

export default function ChainPage() {
  const [unlocked, setUnlocked] = useState(false);
  const [symbol, setSymbol] = useState("SPY");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && localStorage.getItem("arete_unlocked") === "true") {
      setUnlocked(true);
      fetchChain();
    }
  }, []);

  async function fetchChain() {
    setLoading(true);
    try {
      const res = await fetch(`/api/chain?symbol=${symbol}`);
      const json = await res.json();
      setData(json);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  if (!unlocked) return <div className="min-h-screen bg-[#0b0f19] text-white flex items-center justify-center">Locked</div>;

  return (
    <div className="min-h-screen bg-[#0b0f19] text-white">
      <header className="border-b border-zinc-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center text-black font-bold">A</div>
          <div className="text-xl font-semibold">Arete Walls</div>
        </div>
        <nav className="flex gap-6 text-sm">
          <Link href="/" className="text-zinc-400 hover:text-white">Walls</Link>
          <Link href="/chain" className="text-white font-medium">Chain</Link>
          <Link href="/history" className="text-zinc-400 hover:text-white">History</Link>
        </nav>
        <div />
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10">
        <div className="flex gap-3 mb-8">
          <input className="bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} />
          <button onClick={fetchChain} className="bg-emerald-500 text-black px-6 rounded-xl font-semibold">{loading ? "..." : "Load Chain"}</button>
        </div>

        {data && (
          <div className="grid md:grid-cols-2 gap-8">
            <div>
              <h2 className="text-xl font-semibold text-cyan-400 mb-4">Top Calls by OI</h2>
              <div className="space-y-3">
                {(data.calls || []).map((c: any) => (
                  <div key={c.strike} className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex justify-between items-center">
                    <div className="text-lg font-medium">{c.strike}</div>
                    <div className="text-right">
                      <div className="text-cyan-400">{c.oi.toLocaleString()} OI</div>
                      <div className="text-xs text-zinc-500">{c.volume?.toLocaleString() || 0} vol</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h2 className="text-xl font-semibold text-red-400 mb-4">Top Puts by OI</h2>
              <div className="space-y-3">
                {(data.puts || []).map((p: any) => (
                  <div key={p.strike} className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex justify-between items-center">
                    <div className="text-lg font-medium">{p.strike}</div>
                    <div className="text-right">
                      <div className="text-red-400">{p.oi.toLocaleString()} OI</div>
                      <div className="text-xs text-zinc-500">{p.volume?.toLocaleString() || 0} vol</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}