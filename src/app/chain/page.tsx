"use client";

import { useState, useEffect } from "react";
import Link from "next/link";

export default function ChainPage() {
  const [symbol, setSymbol] = useState("SPY");
  const [data, setData] = useState<any>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (localStorage.getItem("arete-unlocked") === "true") setUnlocked(true);
  }, []);

  function handleUnlock() {
    if (password === "arete") {
      localStorage.setItem("arete-unlocked", "true");
      setUnlocked(true);
      setError("");
    } else {
      setError("Wrong code");
    }
  }

  async function fetchChain() {
    const res = await fetch(`/api/chain?symbol=${symbol}`);
    const json = await res.json();
    setData(json);
  }

  if (!unlocked) {
    return (
      <div className="min-h-screen bg-[#0b0f19] text-white flex items-center justify-center">
        <div className="w-full max-w-sm text-center">
          <div className="w-12 h-12 bg-emerald-500 rounded-xl flex items-center justify-center text-black font-bold text-xl mx-auto mb-6">A</div>
          <h1 className="text-2xl font-bold mb-2">Arete Walls</h1>
          <p className="text-zinc-400 text-sm mb-6">Enter the access code</p>
          <input type="password" className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-center" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleUnlock()} />
          {error && <p className="text-red-400 text-sm mt-3">{error}</p>}
          <button onClick={handleUnlock} className="mt-4 w-full bg-emerald-500 hover:bg-emerald-400 text-black font-semibold py-3 rounded-xl">Unlock</button>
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
        <nav className="flex gap-6 text-sm">
          <Link href="/" className="text-zinc-400 hover:text-white">Walls</Link>
          <Link href="/chain" className="text-white font-medium">Chain</Link>
        </nav>
        <button onClick={() => { localStorage.removeItem("arete-unlocked"); setUnlocked(false); }} className="text-xs text-zinc-500">Lock</button>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10">
        <div className="flex gap-3 mb-8">
          <input className="bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} />
          <button onClick={fetchChain} className="bg-emerald-500 text-black px-6 rounded-xl font-semibold">Load Chain</button>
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
                      <div className="text-xs text-zinc-500">{c.volume.toLocaleString()} vol</div>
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
                      <div className="text-xs text-zinc-500">{p.volume.toLocaleString()} vol</div>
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