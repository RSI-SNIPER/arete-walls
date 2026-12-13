// Shared, server-side wall history (Upstash Redis over its REST API; plain fetch, no dependency).
// One record per ticker per ET date at  {prefix}:{SYMBOL}:{YYYY-MM-DD}  (prefix "walls"), TTL 45 days.
// The record stays the compact anchor + change log (plus two session numbers: dailyMove, prevClose).
// Same anchor/log rules as the browser version (applyReading in wallHistory.ts):
//   anchor = first reading at/after 7:00 AM ET; before 7:00 AM ET the previous day's record is returned;
//   each wall change is logged once.
//   Saturday/Sunday ET never writes a key.
// Writes use compare-and-set (a small Lua script), so concurrent requests/instances never double-log.
// If Redis isn't configured or is down, everything returns null and the browser falls back to localStorage.
import { addDays } from "./polygon";
import { applyReading, etDateOf, isWeekendDate, normalizeHistory, wallsFromPayload, type WallHistory } from "./wallHistory";
import { buildCloseWeek, type CloseWeek, type RecordMap } from "./closeWeek";
import type { WallsBundle } from "./walls";

const TTL_SECONDS = 45 * 24 * 60 * 60;
const LOOKBACK_DAYS = 4; // when today has no record yet, show the most recent one from the last 4 days
const REF_DAYS = 45; // MGET window matches the 45-day retention so Last Week and 1 Month can read every stored snapshot
const TIMEOUT_MS = 3000; // 45 compact records; a fast Redis still returns immediately
const BACKOFF_MS = 30_000;

const prefix = () => (process.env.WALLS_HISTORY_PREFIX || "walls").trim();
const baseUrl = () => (process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, "");
const token = () => (process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();

export const serverHistoryConfigured = () => !!baseUrl() && !!token();

let downUntil = 0; // after a Redis error, skip Redis briefly so requests aren't slowed

async function redis(args: (string | number)[], timeoutMs = TIMEOUT_MS): Promise<any> {
  const res = await fetch(baseUrl(), {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = (await res.json().catch(() => ({}))) as { result?: unknown; error?: string };
  if (!res.ok || j.error) throw new Error(j.error || `Redis HTTP ${res.status}`);
  return j.result;
}

// Set the new value only if the key still holds exactly what we read ("" = key must not exist).
const CAS_SCRIPT = `
local cur = redis.call('GET', KEYS[1])
if (not cur and ARGV[1] == '') or cur == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3]))
  return 1
end
return 0`;

const keyOf = (symbol: string, date: string) => `${prefix()}:${symbol}:${date}`;

// Reads today's record (or the latest earlier one), applies this reading, writes if it changed anything.
// `nowIso` is for tests only.
export type ServerHistory = { history: WallHistory | null; closeWeek: CloseWeek | null };

export async function recordServerHistory(
  symbolRaw: string,
  asOf: string,
  payload: Record<string, any>,
  nowIso?: string
): Promise<WallHistory | null> {
  return (await recordServerHistoryFull(symbolRaw, asOf, payload, nowIso)).history;
}

export async function recordServerHistoryFull(
  symbolRaw: string,
  asOf: string,
  payload: Record<string, any>,
  nowIso?: string
): Promise<ServerHistory> {
  const none: ServerHistory = { history: null, closeWeek: null };
  if (!serverHistoryConfigured() || Date.now() < downUntil) return none;
  try {
    const symbol = String(symbolRaw || "").trim().toUpperCase();
    const now = nowIso || new Date().toISOString();
    const today = etDateOf(now);
    if (!symbol || !today) return none;
    const weekend = isWeekendDate(today);
    const { values, exp } = wallsFromPayload(payload);
    if (Object.keys(values).length === 0) return none;

    const keys = Array.from({ length: REF_DAYS + 1 }, (_, i) => keyOf(symbol, addDays(today, -i)));

    let last: WallHistory | null = null;
    const finish = (h: WallHistory | null, raws: (string | null)[]): ServerHistory => {
      if (!h) return none;
      try {
        const records: RecordMap = {};
        raws.forEach((raw, i) => {
          if (!raw || i === 0) return;
          const d = keys[i].slice(keys[i].lastIndexOf(":") + 1);
          try { records[d] = normalizeHistory(JSON.parse(raw), symbol); } catch { /* skip a bad record */ }
        });
        return { history: h, closeWeek: buildCloseWeek(records, h, spotOf(payload), now) };
      } catch {
        return { history: h, closeWeek: null }; // never let the extras break the history
      }
    };
    for (let attempt = 0; attempt < 4; attempt++) {
      const raws = (await redis(["MGET", ...keys])) as (string | null)[];
      // The record we show/update is the newest weekday in the short lookback. Weekend keys are ignored
      // so a stray Saturday snapshot cannot hide Friday or become the write target.
      const idx = raws.findIndex((r, i) => {
        if (!r || i > LOOKBACK_DAYS) return false;
        const d = keys[i].slice(keys[i].lastIndexOf(":") + 1);
        return !isWeekendDate(d);
      });
      const stored = idx >= 0 ? normalizeHistory(JSON.parse(raws[idx] as string), symbol) : null;
      const r = applyReading(stored, symbol, asOf, values, exp, now, spotOf(payload));
      last = r.h;
      // Weekend guard is also inside applyReading; this is the persist-path guarantee that a Sat/Sun key is never SET.
      if (!r.h || !r.write || weekend) return finish(r.h, raws);
      stampSession(r.h, payload);
      const nextRaw = JSON.stringify(r.h);
      const todayRaw = idx === 0 ? (raws[0] as string) : "";
      if (nextRaw === todayRaw) return finish(r.h, raws); // nothing new
      const ok = await redis(["EVAL", CAS_SCRIPT, 1, keys[0], todayRaw, nextRaw, TTL_SECONDS]);
      if (ok === 1) return finish(r.h, raws);
      // someone else wrote first: re-read and re-apply (their change is then not logged twice)
    }
    return { history: last, closeWeek: null };
  } catch {
    downUntil = Date.now() + BACKOFF_MS;
    return none;
  }
}

const spotOf = (payload: Record<string, any>) => {
  const n = parseFloat(String(payload?.spot ?? ""));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

// First positive number only. Later readings must not overwrite it (the 7:00 AM snapshot is the one Wall History uses).
const posNum = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

function stampSession(h: WallHistory, payload: Record<string, unknown>) {
  if (h.dailyMove == null) {
    const dm = posNum(payload?.dailyMove);
    if (dm) h.dailyMove = dm;
  }
  if (h.prevClose == null) {
    const pc = posNum(payload?.prevClose);
    if (pc) h.prevClose = pc;
  }
}

const EXPIRE_SCRIPT = `
local ttl = tonumber(ARGV[1])
for i = 1, #KEYS do
  if redis.call('EXISTS', KEYS[i]) == 1 then
    redis.call('EXPIRE', KEYS[i], ttl)
  end
end
return 1`;

// Read saved daily snapshots for an inclusive ET date range. Never writes a wall record.
// Best-effort: refreshes TTL on keys that still exist so snapshots captured under the old
// 10-day TTL are kept for the 45-day window once this symbol is viewed. A Redis miss returns {}.
export async function readHistoryRange(symbolRaw: string, from: string, to: string): Promise<RecordMap> {
  const symbol = String(symbolRaw || "").trim().toUpperCase();
  const out: RecordMap = {};
  if (!symbol || !from || !to || from > to || !serverHistoryConfigured() || Date.now() < downUntil) return out;
  const dates: string[] = [];
  for (let d = from; d <= to && dates.length < 50; d = addDays(d, 1)) {
    if (!isWeekendDate(d)) dates.push(d);
  }
  if (!dates.length) return out;
  try {
    const keys = dates.map((d) => keyOf(symbol, d));
    const raws = (await redis(["MGET", ...keys], 4000)) as (string | null)[];
    raws.forEach((raw, i) => {
      if (!raw) return;
      try {
        const h = normalizeHistory(JSON.parse(raw), symbol);
        if (h) out[dates[i]] = h;
      } catch {
        // skip a bad record
      }
    });
    // Retention refresh is optional. A failure here must not hide the records we already read
    // and must not trip the live-path backoff.
    try {
      await redis(["EVAL", EXPIRE_SCRIPT, keys.length, ...keys, TTL_SECONDS], 4000);
    } catch {
      // ignore
    }
    return out;
  } catch {
    return out;
  }
}

// One Redis round trip per cached bundle (the same bundle object is shared by /api/walls and /api/chain).
const memo = new WeakMap<object, Promise<ServerHistory>>();
export function historyWithCloseWeek(bundle: WallsBundle): Promise<ServerHistory> {
  let p = memo.get(bundle);
  if (!p) {
    p = recordServerHistoryFull(String(bundle.payload?.symbol || ""), bundle.asOf, bundle.payload);
    memo.set(bundle, p);
  }
  return p;
}
export async function historyForBundle(bundle: WallsBundle): Promise<WallHistory | null> {
  return (await historyWithCloseWeek(bundle)).history;
}
