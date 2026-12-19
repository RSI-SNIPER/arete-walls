import { NextResponse } from "next/server";
import { recordAcceptance } from "@/lib/acceptanceLog";
import {
  authenticate,
  clientIp,
  createSessionCookie,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth";
import { TERMS_VERSION } from "@/lib/terms";

export async function POST(request: Request) {
  let body: { password?: unknown; accepted?: unknown; termsVersion?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (body.accepted !== true || body.termsVersion !== TERMS_VERSION) {
    return NextResponse.json({ error: "Terms acceptance required" }, { status: 400 });
  }

  const password = typeof body.password === "string" ? body.password : "";
  const account = authenticate(password);
  if (!account) {
    return NextResponse.json({ error: "Wrong password" }, { status: 401 });
  }

  const cookie = createSessionCookie(account);
  if (!cookie) {
    return NextResponse.json({ error: "Login unavailable" }, { status: 503 });
  }

  await recordAcceptance({
    username: account,
    timestamp: new Date().toISOString(),
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent") || "",
    termsVersion: TERMS_VERSION,
  });

  const res = NextResponse.json({ ok: true, username: account, termsVersion: TERMS_VERSION });
  res.cookies.set(SESSION_COOKIE, cookie, sessionCookieOptions());
  return res;
}
