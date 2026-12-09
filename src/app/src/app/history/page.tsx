"use client";

import { useState, useEffect } from "react";
import Link from "next/link";

export default function HistoryPage() {
  const [unlocked, setUnlocked] = useState(false);
  const [symbol, setSymbol] = useState("SPY");
  const [history, setHistory] = useState<any[]>([]);

  useEffect(() => {
    if (typeof window !== "undefined" && localStorage.getItem("arete_unlocked") === "true") {
      setUnlocked(true);
      loadHistory();
    }
  }, []);

  function loadHistory() {
    const saved = localStorage.getItem(`history_${symbol}`);
    if (saved) setHistory(JSON.parse(saved));
    else setHistory([]);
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
          <Link href="/chain" className="text-zinc-400 hover:text-white">Chain</Link>
          <Link href="/history" className="text-white font-medium">History</Link>
        </nav>
        <div />
      </header>

      <main className="max-w-4xl mx-auto px-6 py-10">
        <div className="flex gap-3 mb-8">
          <input className="bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} />
          <button onClick={loadHistory} className="bg-emerald-500 text-black px-6 rounded-xl font-semibold">Load History</button>
        </div>

        <h2 className="text-2xl font-semibold mb-6">Wall History — {symbol}</h2>

        {history.length === 0 ? (
          <div className="text-zinc-500">No history yet for this symbol. Look it up on the main page a few times and it will start tracking.</div>
        ) : (
          <div className="space-y-3">
            {history.slice().reverse().map((h: any, i: number) => (
              <div key={i} className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex justify-between items-center">
                <div className="text-sm text-zinc-400">{h.date}</div>
                <div className="flex gap-8">
                  <div>CW: <span className="text-emerald-400 font-medium">{h.callWall || "—"}</span></div>
                  <div>PW: <span className="text-red-400 font-medium">{h.putWall || "—"}</span></div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}