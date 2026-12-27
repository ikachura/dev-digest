import type { CSSProperties } from "react";

export const s = {
  root: {
    padding: "12px 16px",
    fontSize: 13,
    lineHeight: 1.55,
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
  title: { margin: 0, fontSize: 14, fontWeight: 700 } satisfies CSSProperties,
  list: { margin: "6px 0", padding: 0, listStyle: "none" } satisfies CSSProperties,
  text: { margin: "6px 0 0" } satisfies CSSProperties,
  cases: { margin: "4px 0 0", paddingLeft: 18, listStyle: "disc", overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
