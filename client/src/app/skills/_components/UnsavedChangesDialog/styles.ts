import type { CSSProperties } from "react";

/** Co-located styles for UnsavedChangesDialog. */
export const s = {
  body: { padding: "18px 24px", fontSize: 14, lineHeight: 1.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  hint: { marginTop: 10, fontSize: 13, color: "var(--warn)" } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
};
