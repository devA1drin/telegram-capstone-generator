import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_COOKIE,
  checkLoginRateLimit,
  clearLoginRateLimit,
  createSessionToken,
  sessionCookieOptions,
  verifyPassword,
} from "../../../../lib/admin-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  const limit = checkLoginRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many attempts. Try again in ${limit.retryAfterSec}s.` },
      { status: 429 },
    );
  }

  let body: { password?: string };
  try {
    body = (await request.json()) as { password?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }

  if (!verifyPassword(body.password ?? "")) {
    return NextResponse.json({ ok: false, error: "Invalid password" }, { status: 401 });
  }

  clearLoginRateLimit(ip);
  const token = createSessionToken();
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, token, sessionCookieOptions());
  return response;
}
