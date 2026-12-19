import { createHash, createHmac, timingSafeEqual } from "crypto";
import { TERMS_VERSION } from "@/lib/terms";

export const SESSION_COOKIE = "arete-session";
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7;

export type SessionPayload = {
  u: string;
  v: string;
  exp: number;
};

function sha256(value: string) {
  return createHash("sha256").update(value).digest();
}

export function safeEqual(a: string, b: string) {
  return timingSafeEqual(sha256(a), sha256(b));
}

// Previous client-side site password, used only when SITE_PASSWORD is unset so the
// existing login keeps working until the env var is configured.
const LEGACY_SITE_PASSWORD = "arete2026";

function sitePassword() {
  return (process.env.SITE_PASSWORD || "").trim() || LEGACY_SITE_PASSWORD;
}

function adminPassword() {
  return (process.env.ADMIN_PASSWORD || "").trim();
}

function sessionSecret() {
  const explicit = (process.env.AUTH_SECRET || "").trim();
  if (explicit) return explicit;
  const site = sitePassword();
  return site ? `arete-session:${site}` : "";
}

export function authenticate(password: string): string | null {
  const given = password;
  const site = sitePassword();
  const admin = adminPassword();

  // Always compare both accounts so timing does not reveal which password matched.
  const siteMatch = site ? safeEqual(given, site) : (safeEqual(given, "missing-site-password"), false);
  const adminMatch = admin ? safeEqual(given, admin) : (safeEqual(given, "missing-admin-password"), false);

  if (adminMatch) return "admin";
  if (siteMatch) return "anthony";
  return null;
}

function sign(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createSessionCookie(username: string) {
  const secret = sessionSecret();
  if (!secret) return null;
  const payload: SessionPayload = {
    u: username,
    v: TERMS_VERSION,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function readSessionCookie(value: string | undefined): SessionPayload | null {
  if (!value) return null;
  const secret = sessionSecret();
  if (!secret) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  const expected = sign(body, secret);
  const macBuf = Buffer.from(mac);
  const expectedBuf = Buffer.from(expected);
  if (macBuf.length !== expectedBuf.length || !timingSafeEqual(macBuf, expectedBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (!payload?.u || !payload?.v || !payload?.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (payload.u !== "anthony" && payload.u !== "admin") return null;
    return payload;
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  };
}

export function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const first = forwarded.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip") || "";
}
