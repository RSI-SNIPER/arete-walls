"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// "Pro terminal ladder" for the Walls Chain page: dense strike ladder with calls on the left, puts on the
// right, size-shaded cells, wall/level tags beside the strike, a SPOT divider and expected-move bands.
import { fmtAsOfET } from "@/components/shared";

const NA = "\u2014";

// ---- formatting ----------------------------------------------------------
const fmtInt = (n: number | null | undefined) => (n === null || n === undefined ? NA : n.toLocaleString("en-US"));
const fmtPx = (n: number | null | undefined) =>
  n === null || n === undefined ? NA : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtIV = (v: number | null | undefined) => (v === null || v === undefined || v <= 0 ? NA : (v * 100).toFixed(1) + "%");
const fmtGex = (v: number | null | undefined) => {
  if (v === null || v === undefined) return NA;
  const m = Math.abs(v) / 1e6;
  if (m < 0.05) return NA;
  return m.toFixed(1) + "M";
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (d: string) => `${MON[parseInt(d.slice(5, 7), 10) - 1]} ${parseInt(d.slice(8, 10), 10)}`;
const longDate = (d: string) => `${shortDate(d)}, ${d.slice(0, 4)}`;
const dteLabel = (e: { dte: number; tag: string } | undefined) => (e ? e.tag || (e.dte <= 1 ? `${e.dte}DTE` : "") : "");

// ---- tags ------------------------------------------------------------------
type Tone = "g" | "r" | "p" | "n";
type Pill = { label: string; tone: Tone; side: "L" | "R" };
const toneCls: Record<Tone, string> = {
  g: "text-[#5BD75B] bg-[rgba(91,215,91,0.16)] border-[rgba(91,215,91,0.35)]",
  r: "text-[#ff6b6b] bg-[rgba(239,68,68,0.16)] border-[rgba(239,68,68,0.35)]",
  p: "text-[#c4b5fd] bg-[rgba(167,139,250,0.16)] border-[rgba(167,139,250,0.35)]",
  n: "text-[#e4e4e7] bg-[#26262b] border-[#3a3a42]",
};
function PillTag({ p }: { p: Pill }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-[3px] border px-[6px] font-mono text-[10px] font-semibold tabular-nums leading-[15px] tracking-[0.02em] ${toneCls[p.tone]}`}>
      {p.label}
    </span>
  );
}

// ---- shading ---------------------------------------------------------------
const heat = (v: number | null | undefined, max: number, rgb: string, power: number, cap: number): string | undefined => {
  if (!v || max <= 0) return undefined;
  const a = cap * Math.min(1, v / max) ** power;
  return `rgba(${rgb},${a.toFixed(3)})`;
};
const GREEN = "91,215,91";
const RED = "239,68,68";
const SLATE = "148,163,184";
const AMBER = "245,165,36";

// ---- layout ----------------------------------------------------------------
// rail | calls: GEX IV Bid Ask Vol OI | strike | puts: OI Vol Bid Ask IV GEX   (phones: GEX IV OI | strike | OI IV GEX)
const GRID = "grid grid-cols-[6px_repeat(3,minmax(0,1fr))_108px_repeat(3,minmax(0,1fr))] sm:grid-cols-[8px_repeat(6,minmax(0,1fr))_minmax(0,5fr)_repeat(6,minmax(0,1fr))]";
const GROUP_GRID = "grid grid-cols-[6px_minmax(0,3fr)_108px_minmax(0,3fr)] sm:grid-cols-[8px_minmax(0,6fr)_minmax(0,5fr)_minmax(0,6fr)]";
const HIDE_SM = "hidden sm:flex";
const cellBase = "flex h-[23px] items-center justify-end border-b border-[#17171b] px-1 sm:px-2 text-[11px] sm:text-[12px]";
const thBase = "px-1 sm:px-2 py-[6px] text-right text-[9.5px] sm:text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#8b8b93]";

type Em = { daily: number | null; weekly: number | null } | null;

export default function ChainLadder({ data, em }: { data: any; em: Em }) {
  const allRows: any[] = data?.rows || [];
  const spot: number = data?.spot ?? 0;
  const w = data?.walls || {};
  const st = data?.isNearest ? "ST" : "Exp";
  const expInfo = (data?.expirations || []).find((e: any) => e.date === data?.exp);
  const daily = em?.daily && em.daily > 0 ? em.daily : null;
  const weekly = em?.weekly && em.weekly > 0 ? em.weekly : null;
  const dLo = daily ? spot - daily : null;
  const dHi = daily ? spot + daily : null;
  const wLo = weekly ? spot - weekly : null;
  const wHi = weekly ? spot + weekly : null;

  // ---- visible strike window: about +/- the daily expected move, stretched to take in nearby walls ----
  const levels: number[] = [w.callWall, w.putWall, w.hvl, w.shortCallWall, w.shortPutWall, w.gammaLevel, w.maxPain].filter(
    (n: any) => typeof n === "number" && n > 0
  );
  let centerIdx = 0;
  for (let i = 0; i < allRows.length; i++) {
    if (Math.abs(allRows[i].strike - spot) < Math.abs(allRows[centerIdx].strike - spot)) centerIdx = i;
  }
  let rows: any[] = allRows;
  if (allRows.length) {
    if (daily) {
      let lo = spot - daily * 1.25;
      let hi = spot + daily * 1.25;
      for (const l of levels) {
        if (Math.abs(l - spot) <= daily * 2.2) {
          lo = Math.min(lo, l);
          hi = Math.max(hi, l);
        }
      }
      rows = allRows.filter((r) => r.strike >= lo && r.strike <= hi);
      if (rows.length < 21) rows = allRows.slice(Math.max(0, centerIdx - 10), centerIdx + 11);
      if (rows.length > 110) {
        const c = rows.findIndex((r) => r.strike === allRows[centerIdx].strike);
        rows = rows.slice(Math.max(0, c - 55), Math.max(0, c - 55) + 111);
      }
    } else {
      rows = allRows.slice(Math.max(0, centerIdx - 12), centerIdx + 13);
    }
  }

  const maxOI = rows.reduce((m, r) => Math.max(m, r.call.oi, r.put.oi), 0);
  const maxVol = rows.reduce((m, r) => Math.max(m, r.call.volume, r.put.volume), 0);
  const maxGex = rows.reduce((m, r) => Math.max(m, r.call.gex, r.put.gex), 0);
  const maxIV = rows.reduce((m, r) => Math.max(m, r.call.iv || 0, r.put.iv || 0), 0);

  const pillsAt = (k: number): Pill[] => {
    const out: Pill[] = [];
    if (w.callWall === k) out.push({ label: "Call Wall", tone: "g", side: "L" });
    if (w.shortCallWall === k && w.shortCallWall !== w.callWall) out.push({ label: `${st} Call Wall`, tone: "g", side: "L" });
    if (w.maxPain === k) out.push({ label: "Max Pain", tone: "n", side: "L" });
    if (w.putWall === k) out.push({ label: "Put Wall", tone: "r", side: "R" });
    if (w.shortPutWall === k && w.shortPutWall !== w.putWall) out.push({ label: `${st} Put Wall`, tone: "r", side: "R" });
    if (w.gammaLevel === k) out.push({ label: "Gamma Level", tone: "p", side: "R" });
    if (w.hvl === k) out.push({ label: "HVL", tone: "p", side: "R" });
    return out;
  };

  // walls that sit outside the strikes on screen
  const lowK = rows.length ? rows[0].strike : 0;
  const highK = rows.length ? rows[rows.length - 1].strike : 0;
  const outside: { label: string; k: number; tone: Tone }[] = [];
  const addOut = (label: string, k: number | null, tone: Tone) => {
    if (k && (k < lowK || k > highK)) outside.push({ label, k, tone });
  };
  addOut("Call Wall", w.callWall, "g");
  addOut("Put Wall", w.putWall, "r");
  addOut(`${st} Call Wall`, w.shortCallWall, "g");
  addOut(`${st} Put Wall`, w.shortPutWall, "r");
  addOut("Gamma Level", w.gammaLevel, "p");
  addOut("Max Pain", w.maxPain, "n");
  addOut("HVL", w.hvl, "p");

  // ---- ladder items: rows (highest strike first) with the SPOT divider and EM lines slotted between them ----
  type Marker = { kind: "spot" | "dEm" | "wEm"; value: number; label: string };
  const markers: Marker[] = [];
  if (spot) markers.push({ kind: "spot", value: spot, label: `SPOT ${fmtPx(spot)}` });
  if (dHi !== null && dLo !== null) {
    markers.push({ kind: "dEm", value: dHi, label: `DAILY EM HIGH ${fmtPx(dHi)}` });
    markers.push({ kind: "dEm", value: dLo, label: `DAILY EM LOW ${fmtPx(dLo)}` });
  }
  if (wHi !== null && wLo !== null) {
    markers.push({ kind: "wEm", value: wHi, label: `WEEKLY EM HIGH ${fmtPx(wHi)}` });
    markers.push({ kind: "wEm", value: wLo, label: `WEEKLY EM LOW ${fmtPx(wLo)}` });
  }
  const desc = [...rows].reverse();
  const inRange = markers
    .filter((m) => desc.length > 1 && m.value <= desc[0].strike && m.value > desc[desc.length - 1].strike)
    .sort((a, b) => b.value - a.value);

  const items: React.ReactNode[] = [];
  let mi = 0;
  desc.forEach((r) => {
    while (mi < inRange.length && inRange[mi].value > r.strike) {
      const m = inRange[mi++];
      items.push(<MarkerLine key={`m${mi}`} m={m} />);
    }
    const k: number = r.strike;
    const c = r.call;
    const p = r.put;
    const pills = pillsAt(k);
    const L = pills.filter((x) => x.side === "L");
    const R = pills.filter((x) => x.side === "R");
    const inDaily = dLo !== null && dHi !== null && k >= dLo && k <= dHi;
    const inWeekly = wLo !== null && wHi !== null && k >= wLo && k <= wHi;
    const callItm = k < spot;
    const putItm = k > spot;
    const num = (itm: boolean) => (itm ? "text-[#f4f4f5]" : "text-[#d4d4d8]");
    const dim = (itm: boolean) => (itm ? "text-[#c4c4cb]" : "text-[#a1a1aa]");
    items.push(
      <div key={k} className={GRID}>
        <div className="relative border-b border-transparent">
          {(inDaily || inWeekly) && (
            <i className="absolute bottom-0 left-[2px] top-0 w-[4px]" style={{ background: inDaily ? "rgba(245,165,36,0.75)" : "rgba(245,165,36,0.25)" }} />
          )}
        </div>
        <div className={`${cellBase} font-medium ${num(callItm)}`} style={{ background: heat(c.gex, maxGex, GREEN, 0.5, 0.7) }}>
          {fmtGex(c.gex)}
        </div>
        <div className={`${cellBase} ${num(callItm)}`} style={{ background: heat(c.iv, maxIV, SLATE, 0.8, 0.22) }}>
          {fmtIV(c.iv)}
        </div>
        <div className={`${cellBase} ${HIDE_SM} ${dim(callItm)}`}>{fmtPx(c.bid)}</div>
        <div className={`${cellBase} ${HIDE_SM} ${dim(callItm)}`}>{fmtPx(c.ask)}</div>
        <div className={`${cellBase} ${HIDE_SM} ${num(callItm)}`} style={{ background: heat(c.volume, maxVol, GREEN, 0.6, 0.45) }}>
          {fmtInt(c.volume)}
        </div>
        <div className={`${cellBase} font-medium ${num(callItm)}`} style={{ background: heat(c.oi, maxOI, GREEN, 0.5, 0.72) }}>
          {fmtInt(c.oi)}
        </div>

        <div className="flex min-h-[23px] items-center border-x border-b border-[#232328] border-b-[#17171b] bg-[#0d0d10] px-[6px]">
          <div className="w-full sm:grid sm:grid-cols-[1fr_3.25rem_1fr] sm:items-center sm:gap-[6px]">
            <div className="hidden flex-wrap justify-end gap-1 sm:flex">
              {L.map((x) => <PillTag key={x.label} p={x} />)}
            </div>
            <div className="text-center font-mono text-[12.5px] font-bold tabular-nums text-white">{k}</div>
            <div className="hidden flex-wrap justify-start gap-1 sm:flex">
              {R.map((x) => <PillTag key={x.label} p={x} />)}
            </div>
            {pills.length > 0 && (
              <div className="mb-[2px] flex flex-wrap justify-center gap-[3px] sm:hidden">
                {pills.map((x) => <PillTag key={x.label} p={x} />)}
              </div>
            )}
          </div>
        </div>

        <div className={`${cellBase} font-medium ${num(putItm)}`} style={{ background: heat(p.oi, maxOI, RED, 0.5, 0.72) }}>
          {fmtInt(p.oi)}
        </div>
        <div className={`${cellBase} ${HIDE_SM} ${num(putItm)}`} style={{ background: heat(p.volume, maxVol, RED, 0.6, 0.45) }}>
          {fmtInt(p.volume)}
        </div>
        <div className={`${cellBase} ${HIDE_SM} ${dim(putItm)}`}>{fmtPx(p.bid)}</div>
        <div className={`${cellBase} ${HIDE_SM} ${dim(putItm)}`}>{fmtPx(p.ask)}</div>
        <div className={`${cellBase} ${num(putItm)}`} style={{ background: heat(p.iv, maxIV, SLATE, 0.8, 0.22) }}>
          {fmtIV(p.iv)}
        </div>
        <div className={`${cellBase} font-medium ${num(putItm)}`} style={{ background: heat(p.gex, maxGex, RED, 0.5, 0.7) }}>
          {fmtGex(p.gex)}
        </div>
      </div>
    );
  });

  const exp = expInfo ? dteLabel(expInfo) : "";
  const money = (n: number | null) => (n === null ? NA : `\u00B1$${n.toFixed(2)}`);

  return (
    <>
      <div className="overflow-hidden rounded-[6px] border border-[#232328] bg-[#0b0b0e] font-mono tabular-nums">
        {/* Panel header line */}
        <div className="flex flex-col gap-1 border-b border-[#232328] bg-[#101014] px-[14px] py-[9px] text-[12px] lg:flex-row lg:items-center lg:justify-between">
          <div className="whitespace-normal sm:whitespace-nowrap">
            <b className="tracking-[0.06em] text-[#F5A524]">{data.symbol} CHAIN</b>
            <span className="text-[#d4d4d8]">
              {" \u00B7 "}
              {longDate(data.exp)}
              {exp ? ` \u00B7 ${exp}` : ""}
              {` \u00B7 ${rows.length} strikes`}
            </span>
          </div>
          <div className="text-[11px] leading-[1.5] text-[#8b8b93]">
            GEX = gamma &times; OI &times; 100 &times; spot
            <span className="hidden sm:inline">
              {" \u00B7 "}Daily EM {money(daily)}
              {dLo !== null && dHi !== null ? ` (${fmtPx(dLo)} \u2013 ${fmtPx(dHi)})` : ""}
              {" \u00B7 "}Weekly EM {money(weekly)}
            </span>
            {" \u00B7 "}Updated {fmtAsOfET(data.asOf)}
            {data.source === "unusualwhales" && <span className="ml-2 text-[#F5A524]">Data: Unusual Whales (backup)</span>}
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[340px]">
            {/* group header */}
            <div className={GROUP_GRID}>
              <div />
              <div className="border-b border-[#232328] bg-[rgba(91,215,91,0.05)] py-[5px] text-center text-[11px] font-semibold tracking-[0.22em] text-[#5BD75B]">CALLS</div>
              <div className="border-x border-b border-[#232328] bg-[#0d0d10] py-[5px] text-center text-[11px] font-semibold tracking-[0.2em] text-[#a1a1aa]">STRIKE</div>
              <div className="border-b border-[#232328] bg-[rgba(239,68,68,0.05)] py-[5px] text-center text-[11px] font-semibold tracking-[0.22em] text-[#EF4444]">PUTS</div>
            </div>
            {/* column header */}
            <div className={`${GRID} border-b border-[#232328]`}>
              <div />
              <div className={thBase}>GEX</div>
              <div className={thBase}>IV</div>
              <div className={`${thBase} hidden sm:block`}>Bid</div>
              <div className={`${thBase} hidden sm:block`}>Ask</div>
              <div className={`${thBase} hidden sm:block`}>Volume</div>
              <div className={thBase}>OI</div>
              <div />
              <div className={thBase}>OI</div>
              <div className={`${thBase} hidden sm:block`}>Volume</div>
              <div className={`${thBase} hidden sm:block`}>Bid</div>
              <div className={`${thBase} hidden sm:block`}>Ask</div>
              <div className={thBase}>IV</div>
              <div className={thBase}>GEX</div>
            </div>
            {items}
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="mt-[10px] flex flex-wrap items-center gap-x-[22px] gap-y-2 font-mono text-[11px] tabular-nums text-[#8b8b93]">
        <span>
          <i className="mr-[6px] inline-block h-2 w-[22px] rounded-[2px] align-[-1px]" style={{ background: "rgba(245,165,36,0.75)" }} />
          Daily expected move band
        </span>
        <span>
          <i className="mr-[6px] inline-block h-2 w-[22px] rounded-[2px] align-[-1px]" style={{ background: "rgba(245,165,36,0.25)" }} />
          Weekly expected move band
        </span>
        <span>
          Cell shading = size
          <i className="mx-[6px] inline-block h-2 w-[70px] rounded-[2px] align-[-1px]" style={{ background: "linear-gradient(90deg, rgba(91,215,91,0.05), rgba(91,215,91,0.7))" }} />
          calls
          <i className="mx-[6px] inline-block h-2 w-[70px] rounded-[2px] align-[-1px]" style={{ background: "linear-gradient(90deg, rgba(239,68,68,0.05), rgba(239,68,68,0.7))" }} />
          puts
        </span>
        {outside.length > 0 && (
          <span className="flex flex-wrap items-center gap-[6px]">
            Walls outside this window:
            {outside.map((o) => (
              <span key={o.label} className={`inline-block rounded-[3px] border px-[6px] font-mono text-[10px] font-semibold tabular-nums leading-[15px] ${toneCls[o.tone]}`}>
                {o.label} {o.k}
              </span>
            ))}
          </span>
        )}
        <span className="sm:ml-auto">{NA} = no data from Polygon</span>
      </div>
    </>
  );
}

function MarkerLine({ m }: { m: { kind: "spot" | "dEm" | "wEm"; value: number; label: string } }) {
  if (m.kind === "spot") {
    return (
      <div aria-label="spot" className="relative h-5 bg-[#0b0b0e]">
        <div className="absolute inset-x-0 top-1/2 border-t border-white/85" />
        <span className="absolute left-1/2 top-1/2 z-[3] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-[3px] bg-white px-[9px] py-[1px] font-mono text-[11px] font-bold tabular-nums text-[#09090b]">
          {m.label}
        </span>
      </div>
    );
  }
  const daily = m.kind === "dEm";
  return (
    <div className="relative z-[2] h-0">
      <div className="border-t border-dashed" style={{ borderColor: daily ? "rgba(245,165,36,0.7)" : "rgba(245,165,36,0.38)" }} />
      <span
        className="absolute right-2 -top-2 whitespace-nowrap bg-[#0b0b0e] px-[5px] text-[9.5px] font-semibold tracking-[0.08em]"
        style={{ color: daily ? "#F5A524" : "rgba(245,165,36,0.6)" }}
      >
        {m.label}
      </span>
    </div>
  );
}
