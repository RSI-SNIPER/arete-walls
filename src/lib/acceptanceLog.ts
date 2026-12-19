export type AcceptanceRecord = {
  username: string;
  timestamp: string;
  ip: string;
  userAgent: string;
  termsVersion: string;
};

const LIST_KEY = "terms:acceptance";

function redisConfigured() {
  return !!(process.env.UPSTASH_REDIS_REST_URL || "").trim() && !!(process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
}

async function appendRedis(record: AcceptanceRecord) {
  const baseUrl = (process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, "");
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  const res = await fetch(baseUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["RPUSH", LIST_KEY, JSON.stringify(record)]),
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok || json.error) throw new Error(json.error || `Redis HTTP ${res.status}`);
}

export async function recordAcceptance(record: AcceptanceRecord) {
  console.log(`TERMS_ACCEPTANCE ${JSON.stringify(record)}`);
  if (!redisConfigured()) return { stored: "console" as const };
  try {
    await appendRedis(record);
    return { stored: "redis" as const };
  } catch (err) {
    console.error("TERMS_ACCEPTANCE_REDIS_ERROR", err instanceof Error ? err.message : "Redis write failed");
    return { stored: "console" as const };
  }
}
