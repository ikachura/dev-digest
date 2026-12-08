import type { CSSProperties } from "react";

/** Co-located styles for ConventionsView. */
export const s = {
  page: { maxWidth: 1100, margin: "0 auto", padding: "8px 0 40px" } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 20 } satisfies CSSProperties,
  title: { margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: -0.3 } satisfies CSSProperties,
  repo: { color: "var(--accent-text)" } satisfies CSSProperties,
  subtitle: { margin: "6px 0 0", fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  toolbar: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16 } satisfies CSSProperties,
  count: { fontSize: 13.5, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  banner: (kind: "error" | "info" | "ok"): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    marginBottom: 16,
    borderRadius: 8,
    fontSize: 13.5,
    border: `1px solid var(${kind === "error" ? "--crit" : kind === "ok" ? "--ok" : "--border"})`,
    background: `var(${kind === "error" ? "--crit-bg" : kind === "ok" ? "--ok-bg" : "--bg-surface"})`,
    color: "var(--text-primary)",
  }),
  bannerText: { flex: 1 } satisfies CSSProperties,
  bannerLink: { color: "var(--accent-text)", fontWeight: 500, textDecoration: "none" } satisfies CSSProperties,
  stack: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
};
