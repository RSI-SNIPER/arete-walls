// Net (dealer) GEX levels. Standard convention: calls positive, puts negative.
//   contract GEX = gamma * OI * 100 * spot^2 * 0.01   (dollar gamma for a 1% move)
// Uses the same contracts (and the same gamma/IV gap-filling) that the existing walls use; no extra API calls.
//
// Gamma flip = spot-repricing method (SpotGamma-style): recompute every contract's Black-Scholes gamma at a
// grid of hypothetical spot prices S' (about -10%..+10% of spot), sum the signed dollar GEX at each S', and
// find where that total crosses zero.
import type { Slim } from "./walls";

export type NetGexScope = {
  pos: number | null; // strike with the largest positive net GEX
  neg: number | null; // strike with the most negative net GEX
  flip: number | null; // spot-repriced zero-gamma level (nearest spot if several)
  flipNote: string | null; // when there is no crossing in range, e.g. "below 635" / "above 780"
  total: number | null; // total net GEX in dollars at the current spot (sign = gamma regime)
};

const EMPTY: NetGexScope = { pos: null, neg: null, flip: null, flipNote: null, total: null };

const RATE = 0.04; // r, constant
// q = 0 (dividend yield), constant
const RANGE = 0.1; // grid from -10% to +10% of spot
const STEP = 0.0025; // 0.25% steps -> 81 grid points
const MIN_T = 1 / (365 * 24); // floor time to expiry at 1 hour (0DTE)
const MIN_ABS_DELTA = 0; // delta filter off: dropping |delta|<0.01 contracts moved the SPY flip by ~3% (they matter at repriced spots)
const MAX_CONTRACTS = 4000; // safety cap for the repricing loop

const normPdf = (x: number) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
function normCdf(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

// Years until 4:00pm ET on the expiration date, floored at 1 hour.
function yearsToExpiry(exp: string, nowMs: number) {
  const noonUtc = new Date(exp + "T12:00:00Z");
  const off =
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" })
      .formatToParts(noonUtc)
      .find((p) => p.type === "timeZoneName")?.value || "GMT-5";
  const hours = -parseInt(off.replace("GMT", "") || "-5", 10);
  const closeMs = Date.parse(exp + "T16:00:00Z") + hours * 3600_000;
  return Math.max((closeMs - nowMs) / (365 * 24 * 3600_000), MIN_T);
}

const usableIV = (v: number | null) => typeof v === "number" && v > 0 && v <= 5;

type Prepared = { k: number; sign: number; oi: number; vsqrtT: number; drift: number };

export function netGexOf(list: Slim[], spot: number, nowMs: number = Date.now()): NetGexScope {
  if (!(spot > 0)) return EMPTY;

  // ---- Net GEX + / − levels and total at the current spot (unchanged: uses the provider gamma) ----
  const byStrike = new Map<number, number>();
  for (const c of list) {
    if (!c.k || !(c.gamma > 0) || !(c.oi > 0)) continue; // missing gamma / OI
    if (c.type !== "call" && c.type !== "put") continue;
    const gex = c.gamma * c.oi * 100 * spot * spot * 0.01 * (c.type === "put" ? -1 : 1);
    byStrike.set(c.k, (byStrike.get(c.k) || 0) + gex);
  }
  if (byStrike.size === 0) return EMPTY;
  let pos: number | null = null, neg: number | null = null, posV = 0, negV = 0, total = 0;
  for (const [k, v] of byStrike) {
    total += v;
    if (v > posV) { posV = v; pos = k; }
    if (v < negV) { negV = v; neg = k; }
  }

  // ---- Gamma flip by spot repricing ----
  const tCache = new Map<string, number>();
  const prep: Prepared[] = [];
  for (const c of list) {
    if (!c.k || !(c.oi > 0) || !usableIV(c.iv)) continue;
    if (c.type !== "call" && c.type !== "put") continue;
    let T = tCache.get(c.exp);
    if (T === undefined) {
      T = yearsToExpiry(c.exp, nowMs);
      tCache.set(c.exp, T);
    }
    const v = c.iv as number;
    const vsqrtT = v * Math.sqrt(T);
    const drift = (RATE + 0.5 * v * v) * T;
    const d1 = (Math.log(spot / c.k) + drift) / vsqrtT;
    const delta = c.type === "call" ? normCdf(d1) : normCdf(d1) - 1;
    if (Math.abs(delta) < MIN_ABS_DELTA) continue;
    prep.push({ k: c.k, sign: c.type === "put" ? -1 : 1, oi: c.oi, vsqrtT, drift });
  }
  if (prep.length > MAX_CONTRACTS) {
    prep.sort((a, b) => b.oi - a.oi);
    prep.length = MAX_CONTRACTS;
  }

  let flip: number | null = null;
  let flipNote: string | null = null;
  if (prep.length > 0) {
    const n = Math.round((2 * RANGE) / STEP);
    const grid: number[] = [];
    const vals: number[] = [];
    for (let i = 0; i <= n; i++) {
      const S = spot * (1 - RANGE + i * STEP);
      let sum = 0;
      for (let j = 0; j < prep.length; j++) {
        const p = prep[j];
        const d1 = (Math.log(S / p.k) + p.drift) / p.vsqrtT;
        const gamma = normPdf(d1) / (S * p.vsqrtT);
        sum += p.sign * gamma * p.oi;
      }
      grid.push(S);
      vals.push(sum * 100 * S * S * 0.01);
    }
    const crossings: number[] = [];
    for (let i = 1; i < grid.length; i++) {
      const a = vals[i - 1], b = vals[i];
      if (a === 0) crossings.push(grid[i - 1]);
      else if ((a < 0 && b > 0) || (a > 0 && b < 0)) crossings.push(grid[i - 1] + ((grid[i] - grid[i - 1]) * (0 - a)) / (b - a));
    }
    if (vals[vals.length - 1] === 0) crossings.push(grid[grid.length - 1]);
    for (const x of crossings) {
      if (flip === null || Math.abs(x - spot) < Math.abs(flip - spot)) flip = x;
    }
    if (flip === null) {
      // No crossing in range: say on which side of the range the flip lies.
      // Typical profile rises from negative (low spot) to positive (high spot).
      const lo = grid[0], hi = grid[grid.length - 1];
      const allNeg = vals.every((v) => v < 0);
      const allPos = vals.every((v) => v > 0);
      const rising = vals[vals.length - 1] > vals[0];
      const fmt = (x: number) => (Math.round(x * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });
      if (allNeg) flipNote = rising ? `above ${fmt(hi)}` : `below ${fmt(lo)}`;
      else if (allPos) flipNote = rising ? `below ${fmt(lo)}` : `above ${fmt(hi)}`;
    }
  }

  return {
    pos,
    neg,
    flip: flip === null ? null : Math.round(flip * 10) / 10,
    flipNote,
    total: Math.round(total),
  };
}
