import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, verifySessionToken } from "../../../../lib/admin-auth";
import { getDashboardMetrics } from "../../../../lib/analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(ADMIN_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const metrics = await getDashboardMetrics();
    return NextResponse.json({ ok: true, metrics });
  } catch (error) {
    console.error("Admin stats error:", error);
    return NextResponse.json({ ok: false, error: "Failed to load metrics" }, { status: 500 });
  }
}
