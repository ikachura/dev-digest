import type { CSSProperties } from "react";

/** Co-located styles for OnboardingView. */
export const s = {
  loading: { display: "flex", flexDirection: "column", gap: 16, maxWidth: 1164, margin: "0 auto", padding: "24px 32px 40px" } satisfies CSSProperties,
  page: { display: "flex", alignItems: "flex-start", gap: 32, maxWidth: 1164, margin: "0 auto", padding: "24px 32px 40px" } satisfies CSSProperties,
  contents: { position: "sticky", top: 8, flex: "0 0 170px" } satisfies CSSProperties,
  contentsTitle: { margin: "0 0 10px", fontSize: 11.5, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)" } satisfies CSSProperties,
  contentsList: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  contentsLink: { fontSize: 13, color: "var(--text-secondary)", textDecoration: "none" } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 4 } satisfies CSSProperties,
  title: { margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: -0.3 } satisfies CSSProperties,
  repo: { color: "var(--accent-text)" } satisfies CSSProperties,
  subtitle: { margin: "6px 0 0", fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  banner: (kind: "error" | "warn" | "info"): CSSProperties => ({
    padding: "10px 14px",
    borderRadius: 8,
    fontSize: 13.5,
    lineHeight: 1.5,
    border: `1px solid var(${kind === "error" ? "--crit" : kind === "warn" ? "--warn" : "--border-strong"})`,
    background: `var(${kind === "error" ? "--crit-bg" : kind === "warn" ? "--warn-bg" : "--bg-surface"})`,
    color: "var(--text-primary)",
  }),
  bannerNote: { color: "var(--text-secondary)" } satisfies CSSProperties,
};
