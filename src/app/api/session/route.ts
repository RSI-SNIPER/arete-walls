import { NextResponse } from "next/server";
import { readSessionCookie, SESSION_COOKIE } from "@/lib/auth";
import { TERMS_VERSION } from "@/lib/terms";

export async function GET(request: Request) {
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);

  const session = readSessionCookie(cookie ? decodeURIComponent(cookie) : undefined);
  if (!session || session.v !== TERMS_VERSION) {
    return NextResponse.json({ authenticated: false, termsVersion: TERMS_VERSION }, { status: 200 });
  }

  return NextResponse.json({
    authenticated: true,
    username: session.u,
    termsVersion: session.v,
  });
}
