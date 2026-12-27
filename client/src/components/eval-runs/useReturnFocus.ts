import React from "react";

/** Marks the element that takes the focus when the opener cannot: a start disables its own button. */
export const FOCUS_FALLBACK = "data-eval-focus-fallback";

/** When the dialog closes, focus goes back to the element that opened it. */
export function useReturnFocus() {
  // Read while rendering: `autoFocus` moves the focus before any effect runs.
  const [opener] = React.useState(() => (typeof document === "undefined" ? null : document.activeElement));
  React.useEffect(
    () => () => {
      // After the dialog has left the document, so that a new focus is not taken away.
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
        if (document.activeElement !== document.body) return;
        document.querySelector<HTMLElement>(`[${FOCUS_FALLBACK}]`)?.focus({ preventScroll: true });
      });
    },
    [opener],
  );
}
