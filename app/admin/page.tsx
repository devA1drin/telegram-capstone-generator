import { cookies } from "next/headers";
import { ADMIN_COOKIE, verifySessionToken } from "../../lib/admin-auth";
import { getDashboardMetrics, type DashboardMetrics } from "../../lib/analytics";
import { AdminClient } from "./AdminClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE)?.value;
  const authenticated = verifySessionToken(token);
  let initialMetrics: DashboardMetrics | null = null;
  if (authenticated) {
    try {
      initialMetrics = await getDashboardMetrics();
    } catch {
      initialMetrics = null;
    }
  }
  return <AdminClient initialAuthenticated={authenticated} initialMetrics={initialMetrics} />;
}
