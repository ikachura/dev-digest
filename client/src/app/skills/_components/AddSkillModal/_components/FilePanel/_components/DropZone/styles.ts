import type { CSSProperties } from "react";

/** Co-located styles for DropZone. */
export const s = {
  /** Tall while empty; a compact row once a file is picked. */
  zone: ({
    over,
    focused,
    invalid,
    picked,
  }: {
    over: boolean;
    focused: boolean;
    invalid: boolean;
    picked: boolean;
  }): CSSProperties => ({
    position: "relative",
    display: "flex",
    flexDirection: picked ? "row" : "column",
    alignItems: "center",
    justifyContent: picked ? "flex-start" : "center",
    gap: picked ? 12 : 6,
    minHeight: picked ? 0 : 150,
    padding: picked ? "12px 16px" : "24px 20px",
    borderRadius: 10,
    border: `1.5px dashed ${over || focused ? "var(--accent)" : invalid ? "var(--crit)" : "var(--border-strong)"}`,
    background: over ? "color-mix(in srgb, var(--accent) 8%, transparent)" : "var(--bg-surface)",
    textAlign: picked ? "left" : "center",
    cursor: "pointer",
    transition: "border-color .12s ease, background .12s ease",
  }),
  /** Visually hidden but focusable, so keyboard users can still open the dialog. */
  input: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
    overflow: "hidden",
    pointerEvents: "none",
  } satisfies CSSProperties,
  icon: (picked: boolean): CSSProperties => ({ color: "var(--text-muted)", flexShrink: 0, marginBottom: picked ? 0 : 4 }),
  picked: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 } satisfies CSSProperties,
  title: { fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  link: { color: "var(--accent)", fontWeight: 600 } satisfies CSSProperties,
  fileName: { fontSize: 14, color: "var(--text-primary)", wordBreak: "break-all" } satisfies CSSProperties,
  hint: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
