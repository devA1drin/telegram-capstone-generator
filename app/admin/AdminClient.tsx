"use client";

import { useCallback, useState } from "react";
import type { DashboardMetrics } from "../../lib/analytics";

const FEATURE_LABELS: Record<string, string> = {
  idea: "Capstone Ideas",
  chapter1: "Chapter 1",
  chapter2: "Chapter 2 (RRL)",
  chapter3: "Chapter 3 (Methodology)",
  manuscript: "Full Manuscript (Ch 1–3)",
  defense_pack: "Title Defense Pack",
  diagrams: "System Diagrams (PNG)",
};

export function AdminClient({
  initialAuthenticated,
  initialMetrics,
}: {
  initialAuthenticated: boolean;
  initialMetrics: DashboardMetrics | null;
}) {
  const [authed, setAuthed] = useState(initialAuthenticated);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(initialMetrics);

  const fetchMetrics = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/stats", { cache: "no-store" });
      if (res.status === 401) {
        setAuthed(false);
        setMetrics(null);
        return;
      }
      const data = await res.json();
      if (data.ok) setMetrics(data.metrics);
      else setError(data.error || "Failed to load metrics");
    } catch {
      setError("Network error while loading stats");
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Sign-in failed");
        setLoading(false);
        return;
      }
      setPassword("");
      setAuthed(true);
      await fetchMetrics();
    } catch {
      setError("Network error");
      setLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthed(false);
    setMetrics(null);
  }

  if (!authed) {
    return (
      <main style={styles.loginWrap}>
        <form onSubmit={handleLogin} style={styles.loginCard}>
          <div style={styles.badge}>ADMIN</div>
          <h1 style={styles.loginTitle}>Capstone Generator Analytics</h1>
          <p style={styles.loginSub}>Sign in with your admin passcode to view bot usage and errors.</p>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Admin passcode"
            autoFocus
            required
            style={styles.input}
          />
          {error ? <p style={styles.errorText}>{error}</p> : null}
          <button type="submit" disabled={loading} style={styles.primaryBtn}>
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>
      </main>
    );
  }

  const maxDaily = Math.max(1, ...(metrics?.dailySeries.map((d) => d.count) ?? [1]));
  const maxFeature = Math.max(1, ...(metrics?.byFeature.map((f) => f.count) ?? [1]));

  return (
    <main style={styles.page}>
      <header style={styles.header}>
        <div>
          <h1 style={styles.h1}>Capstone Generator — Admin Dashboard</h1>
          <p style={styles.subtitle}>
            Asia/Manila (UTC+8) • Last refreshed: {metrics?.generatedAtManila ?? "—"} • Storage:{" "}
            {metrics?.storageMode ?? "—"}
          </p>
        </div>
        <div style={styles.headerActions}>
          <button onClick={fetchMetrics} disabled={loading} style={styles.secondaryBtn}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
          <button onClick={handleLogout} style={styles.dangerBtn}>
            Sign Out
          </button>
        </div>
      </header>

      {error ? <div style={styles.alert}>{error}</div> : null}

      {metrics ? (
        <>
          <section style={styles.kpiGrid}>
            <KpiCard label="Total Users" value={metrics.totalUsers} />
            <KpiCard label="Active Today (PHT)" value={metrics.activeToday} />
            <KpiCard label="Active Last 7 Days" value={metrics.active7d} />
            <KpiCard label="Successful Generations" value={metrics.totalGenerations} />
            <KpiCard label="Errors / Failures" value={metrics.totalErrors} accent={metrics.totalErrors > 0 ? "#B91C1C" : undefined} />
            <KpiCard label="Duplicates Prevented" value={metrics.duplicatesPrevented ?? 0} />
            <KpiCard label="Registered Unique Ideas" value={metrics.registeredIdeas ?? 0} />
          </section>

          <section style={styles.twoCol}>
            <div style={styles.card}>
              <h2 style={styles.h2}>Generations per Day (Last 14 Days, PHT)</h2>
              <div style={styles.barChart}>
                {metrics.dailySeries.map((d) => {
                  const pct = Math.round((d.count / maxDaily) * 100);
                  return (
                    <div key={d.date} style={styles.barCol} title={`${d.date}: ${d.count}`}>
                      <span style={styles.barVal}>{d.count > 0 ? d.count : ""}</span>
                      <div style={styles.barTrack}>
                        <div style={{ ...styles.barFill, height: `${Math.max(pct, d.count > 0 ? 6 : 0)}%` }} />
                      </div>
                      <span style={styles.barLbl}>{d.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={styles.card}>
              <h2 style={styles.h2}>Generations by Feature</h2>
              <div style={styles.listGap}>
                {metrics.byFeature.map((item) => (
                  <div key={item.feature}>
                    <div style={styles.rowBetween}>
                      <span style={styles.rowLabel}>{FEATURE_LABELS[item.feature] ?? item.feature}</span>
                      <strong style={styles.rowCount}>{item.count}</strong>
                    </div>
                    <div style={styles.hBarTrack}>
                      <div
                        style={{
                          ...styles.hBarFill,
                          width: `${Math.round((item.count / maxFeature) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section style={styles.threeCol}>
            <TopCard title="Top Industries" items={metrics.topIndustries} />
            <TopCard title="Top Project Types" items={metrics.topProjectTypes} />
            <TopCard title="Top Tech Stacks" items={metrics.topTechStacks} />
          </section>

          <section style={styles.card}>
            <h2 style={styles.h2}>Recent Generations</h2>
            <div style={styles.tableWrap}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Time (PHT)</th>
                    <th style={styles.th}>User</th>
                    <th style={styles.th}>Feature</th>
                    <th style={styles.th}>Title / Topic</th>
                    <th style={styles.th}>Industry</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.recentGenerations.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={styles.emptyTd}>No generations recorded yet.</td>
                    </tr>
                  ) : (
                    metrics.recentGenerations.map((g) => (
                      <tr key={g.id}>
                        <td style={styles.tdMono}>{g.atManila}</td>
                        <td style={styles.td}>{g.userLabel}</td>
                        <td style={styles.td}>
                          <span style={styles.pill}>{FEATURE_LABELS[g.feature] ?? g.feature}</span>
                        </td>
                        <td style={styles.td}>{g.title}</td>
                        <td style={styles.td}>{g.industry}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section style={styles.card}>
            <h2 style={styles.h2}>Recent Errors / Failures</h2>
            <div style={styles.tableWrap}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Time (PHT)</th>
                    <th style={styles.th}>User</th>
                    <th style={styles.th}>Feature</th>
                    <th style={styles.th}>Kind</th>
                    <th style={styles.th}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.recentErrors.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={styles.emptyTd}>No errors recorded.</td>
                    </tr>
                  ) : (
                    metrics.recentErrors.map((err) => (
                      <tr key={err.id}>
                        <td style={styles.tdMono}>{err.atManila}</td>
                        <td style={styles.td}>{err.userLabel}</td>
                        <td style={styles.td}>{FEATURE_LABELS[err.feature] ?? err.feature}</td>
                        <td style={styles.td}>
                          <span style={styles.errPill}>{err.errorKind}</span>
                        </td>
                        <td style={styles.td}>{err.errorMessage}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <p style={styles.subtitle}>Loading dashboard metrics...</p>
      )}

      <footer style={styles.footer}>
        Developed by <a href="https://github.com/devA1drin" target="_blank" rel="noreferrer">devA1drin</a>
      </footer>
    </main>
  );
}

function KpiCard({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div style={styles.kpiCard}>
      <div style={styles.kpiLabel}>{label}</div>
      <div style={{ ...styles.kpiValue, color: accent ?? "#0F172A" }}>{value}</div>
    </div>
  );
}

function TopCard({ title, items }: { title: string; items: { name: string; count: number }[] }) {
  return (
    <div style={styles.card}>
      <h2 style={styles.h2}>{title}</h2>
      {items.length === 0 ? (
        <p style={styles.emptyText}>No data yet.</p>
      ) : (
        <div style={styles.listGap}>
          {items.map((item) => (
            <div key={item.name} style={styles.rowBetween}>
              <span style={styles.rowLabel}>{item.name}</span>
              <strong style={styles.rowCount}>{item.count}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  loginWrap: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#F1F5F9",
    padding: 20,
    fontFamily: "system-ui, -apple-system, sans-serif",
  },
  loginCard: {
    width: "100%",
    maxWidth: 400,
    background: "#FFFFFF",
    borderRadius: 12,
    padding: 28,
    border: "1px solid #E2E8F0",
    boxShadow: "0 4px 20px rgba(15, 23, 42, 0.06)",
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  badge: {
    alignSelf: "flex-start",
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.08em",
    color: "#1E3A5F",
    background: "#EEF4FB",
    padding: "4px 8px",
    borderRadius: 6,
  },
  loginTitle: { margin: 0, fontSize: 22, color: "#0F172A" },
  loginSub: { margin: 0, fontSize: 14, color: "#475569", lineHeight: 1.5 },
  input: {
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid #CBD5E1",
    fontSize: 15,
    outline: "none",
  },
  primaryBtn: {
    padding: "11px 16px",
    borderRadius: 8,
    border: "none",
    background: "#1E3A5F",
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: 600,
    cursor: "pointer",
  },
  secondaryBtn: {
    padding: "8px 14px",
    borderRadius: 8,
    border: "1px solid #CBD5E1",
    background: "#FFFFFF",
    color: "#0F172A",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
  },
  dangerBtn: {
    padding: "8px 14px",
    borderRadius: 8,
    border: "1px solid #FECACA",
    background: "#FEF2F2",
    color: "#B91C1C",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
  },
  errorText: { margin: 0, fontSize: 13, color: "#B91C1C" },
  page: {
    maxWidth: 1200,
    margin: "0 auto",
    padding: "24px 20px 48px",
    fontFamily: "system-ui, -apple-system, sans-serif",
    color: "#0F172A",
    display: "flex",
    flexDirection: "column",
    gap: 20,
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: 12,
    borderBottom: "1px solid #E2E8F0",
    paddingBottom: 16,
  },
  headerActions: { display: "flex", gap: 8 },
  h1: { margin: 0, fontSize: 24, color: "#0F172A" },
  h2: { margin: "0 0 14px", fontSize: 16, color: "#0F172A" },
  subtitle: { margin: "4px 0 0", fontSize: 13, color: "#64748B" },
  alert: {
    padding: "10px 14px",
    borderRadius: 8,
    background: "#FEF2F2",
    color: "#991B1B",
    border: "1px solid #FECACA",
    fontSize: 14,
  },
  kpiGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: 14,
  },
  kpiCard: {
    background: "#FFFFFF",
    border: "1px solid #E2E8F0",
    borderRadius: 10,
    padding: 16,
  },
  kpiLabel: { fontSize: 12, color: "#64748B", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em" },
  kpiValue: { fontSize: 28, fontWeight: 700, marginTop: 6 },
  twoCol: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
    gap: 16,
  },
  threeCol: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
    gap: 16,
  },
  card: {
    background: "#FFFFFF",
    border: "1px solid #E2E8F0",
    borderRadius: 10,
    padding: 18,
  },
  barChart: {
    display: "flex",
    alignItems: "flex-end",
    gap: 6,
    height: 180,
    paddingTop: 12,
  },
  barCol: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    height: "100%",
    gap: 4,
  },
  barVal: { fontSize: 10, color: "#475569", height: 14 },
  barTrack: {
    width: "100%",
    flex: 1,
    background: "#F1F5F9",
    borderRadius: 4,
    display: "flex",
    alignItems: "flex-end",
    overflow: "hidden",
  },
  barFill: {
    width: "100%",
    background: "#1E3A5F",
    borderRadius: "4px 4px 0 0",
  },
  barLbl: { fontSize: 9, color: "#64748B" },
  listGap: { display: "flex", flexDirection: "column", gap: 10 },
  rowBetween: { display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 },
  rowLabel: { color: "#334155" },
  rowCount: { color: "#0F172A" },
  hBarTrack: { height: 7, background: "#F1F5F9", borderRadius: 4, marginTop: 4, overflow: "hidden" },
  hBarFill: { height: "100%", background: "#1E3A5F", borderRadius: 4 },
  tableWrap: { overflowX: "auto" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 },
  th: {
    textAlign: "left",
    padding: "8px 10px",
    borderBottom: "1px solid #E2E8F0",
    color: "#64748B",
    fontWeight: 600,
    fontSize: 12,
    whiteSpace: "nowrap",
  },
  td: { padding: "9px 10px", borderBottom: "1px solid #F1F5F9", color: "#1E293B" },
  tdMono: {
    padding: "9px 10px",
    borderBottom: "1px solid #F1F5F9",
    color: "#475569",
    fontFamily: "ui-monospace, SFMono-Regular, monospace",
    fontSize: 12,
    whiteSpace: "nowrap",
  },
  emptyTd: { padding: 18, textAlign: "center", color: "#64748B" },
  emptyText: { margin: 0, fontSize: 13, color: "#64748B" },
  pill: {
    display: "inline-block",
    padding: "2px 8px",
    borderRadius: 999,
    background: "#EEF4FB",
    color: "#1E3A5F",
    fontSize: 11,
    fontWeight: 600,
  },
  errPill: {
    display: "inline-block",
    padding: "2px 8px",
    borderRadius: 999,
    background: "#FEF2F2",
    color: "#B91C1C",
    fontSize: 11,
    fontWeight: 600,
  },
  footer: { textAlign: "center", fontSize: 13, color: "#64748B", marginTop: 12 },
};
