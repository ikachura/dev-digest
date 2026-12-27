import type { CSSProperties } from "react";

/** Frame of both eval pages. */
export const page = {
  root: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    gap: 22,
    padding: "24px 32px 44px",
    maxWidth: 1200,
    margin: "0 auto",
  } satisfies CSSProperties,
  header: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 14,
  } satisfies CSSProperties,
  headerText: { flex: "1 1 260px", minWidth: 0 } satisfies CSSProperties,
  actions: { display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12 } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em", overflowWrap: "anywhere" } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 4 } satisfies CSSProperties,
  link: { color: "var(--accent-text)", fontSize: 13 } satisfies CSSProperties,
  content: { display: "flex", flexDirection: "column", gap: 22 } satisfies CSSProperties,
  /** A progress box; it has no space while nothing runs. */
  progress: { marginBottom: 14 } satisfies CSSProperties,
  more: { marginTop: 12 } satisfies CSSProperties,
} as const;
