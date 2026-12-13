// Pure checks for Wall History dates, hit/hold, missing archives, and weekend writes.
import assert from "node:assert/strict";
import { applyReading, type WallHistory } from "../src/lib/wallHistory";
import { buildHistoryView, callHit, putHit, parseRange, rangeMondays, sessionDate } from "../src/lib/historyView";
import { parseDailyAggs, type DailyBar } from "../src/lib/dailyBars";

assert.equal(sessionDate("2026-12-13"), "2026-12-11"); // Sunday → Friday
assert.equal(sessionDate("2026-12-12"), "2026-12-11"); // Saturday → Friday
assert.deepEqual(rangeMondays("2026-12-13", "this_week"), ["2026-12-07"]);
assert.deepEqual(rangeMondays("2026-12-13", "last_week"), ["2026-11-30"]);
assert.deepEqual(rangeMondays("2026-12-13", "1m"), ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"]);
assert.equal(parseRange("nope"), "this_week");
assert.equal(parseRange("1m"), "1m");

assert.equal(callHit(700, 699.3, 698.3), "held");
assert.equal(callHit(705, 701.8, 700.9), "not_tested");
assert.equal(callHit(705, 710, 708), "breached");
assert.equal(putHit(685, 685.1, 686.5), "held");
assert.equal(putHit(690, 680, 675), "breached");

const weekend = applyReading(null, "SPY", "2026-12-13T15:00:00.000Z", { callWall: 710 }, "", "2026-12-13T15:00:00.000Z", 700);
assert.equal(weekend.write, false);
assert.equal(weekend.h, null);

const friday = applyReading(null, "SPY", "2026-12-11T15:00:00.000Z", { callWall: 710, putWall: 695, hvl: 700 }, "", "2026-12-11T15:00:00.000Z", 704);
assert.equal(friday.write, true);
assert.equal(friday.h?.date, "2026-12-11");
assert.equal(friday.h?.anchored, true);
assert.equal(friday.h?.open.callWall, 710);

function rec(date: string, call: number, put: number, hvl: number, dailyMove?: number, prevClose?: number): WallHistory {
  return {
    v: 1,
    symbol: "SPY",
    date,
    anchored: true,
    open: { callWall: call, putWall: put, hvl },
    openAt: {},
    openExp: {},
    last: { callWall: call, putWall: put, hvl },
    lastExp: {},
    changes: [],
    dailyMove,
    prevClose,
  };
}

const prior: DailyBar = { date: "2026-11-27", o: 690, h: 694, l: 688, c: 693.4 };
const mon: DailyBar = { date: "2026-11-30", o: 692.6, h: 693.2, l: 685.1, c: 686.5 };
const tue: DailyBar = { date: "2026-12-01", o: 687, h: 691.6, l: 686.2, c: 691.7 };
const wed: DailyBar = { date: "2026-12-02", o: 692.1, h: 696.6, l: 691.6, c: 696.4 };
const thu: DailyBar = { date: "2026-12-03", o: 696, h: 699.3, l: 696, c: 698.3 };
const fri: DailyBar = { date: "2026-12-04", o: 698.8, h: 701.8, l: 697.9, c: 700.9 };

const view = buildHistoryView({
  symbol: "spy",
  range: "last_week",
  today: "2026-12-13",
  records: {
    "2026-11-30": rec("2026-11-30", 705, 685, 690, 5.24, 693.4),
    "2026-12-01": rec("2026-12-01", 695, 685, 685, 5.19, 686.5),
    "2026-12-03": rec("2026-12-03", 700, 685, 690, 5.26, 696.4),
    // Wednesday and Friday intentionally have no snapshot.
  },
  bars: [prior, mon, tue, wed, thu, fri],
});

assert.equal(view.symbol, "SPY");
assert.equal(view.label, "Nov 30 – Dec 4");
assert.equal(view.archiveGaps, 2);
assert.ok(view.note && view.note.includes("accumulates daily"));
const week = view.weeks[0];
assert.equal(week.monOpen, 692.6);
assert.equal(week.friClose, 700.9);
assert.equal(week.callFrom, 705);
assert.equal(week.callTo, 700); // last archived day is Thursday, not a fabricated Friday
assert.equal(week.days[0].callHit, "not_tested");
assert.equal(week.days[0].putHit, "held");
assert.equal(week.days[0].insideEm, false);
assert.ok(Math.abs((week.days[0].maxExcursion ?? 0) - 8.3) < 0.02);
assert.equal(week.days[2].archived, false);
assert.equal(week.days[2].bar?.c, 696.4);
assert.equal(week.days[2].call, null);
assert.equal(week.days[4].archived, false);
assert.equal(week.putHeld, 2);
assert.ok(week.weeklyEm != null && Math.abs(week.weeklyEm - 5.24 * Math.sqrt(5)) < 0.001);
assert.equal(week.insideWeekly, true);

const empty = buildHistoryView({
  symbol: "QQQ",
  range: "1m",
  today: "2026-12-13",
  records: {},
  bars: [mon, tue, wed, thu, fri],
});
assert.equal(empty.weeks.length, 4);
assert.ok(empty.archiveGaps > 0);
assert.equal(empty.weeks[2].callFrom, null);
const blob = JSON.stringify(empty);
assert.equal(blob.includes("NaN"), false);
assert.equal(blob.includes("Infinity"), false);

const noBars = buildHistoryView({
  symbol: "IWM",
  range: "last_week",
  today: "2026-12-13",
  records: { "2026-12-04": rec("2026-12-04", 710, 695, 700) },
  bars: [],
});
assert.equal(noBars.weeks[0].archivedDays, 1);
assert.equal(noBars.weeks[0].callTo, 710);
assert.equal(noBars.weeks[0].friClose, null);
assert.ok(noBars.note && noBars.note.includes("price bars are unavailable"));

// Polygon daily stamp: 2026-11-30 00:00 UTC is still Nov 29 evening in New York. +6h lands on the 30th.
const parsed = parseDailyAggs({ results: [{ t: Date.parse("2026-11-30T00:00:00Z"), o: 1, h: 2, l: 0.5, c: 1.5 }] }, "2026-11-01", "2026-12-31");
assert.equal(parsed[0].date, "2026-11-30");
assert.equal(parsed[0].l, 0.5);
assert.equal(parsed[0].h, 2);

console.log("history view checks ok");
