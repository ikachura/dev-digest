import React from "react";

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
      });
    },
    [opener],
  );
}
