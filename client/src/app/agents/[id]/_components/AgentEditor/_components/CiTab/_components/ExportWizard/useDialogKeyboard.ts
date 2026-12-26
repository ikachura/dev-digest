"use client";

import React from "react";

const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])";

/** A dialog that opens over this one comes after it in the document (see `Drawer`). */
function isTopDialog(dialog: Element): boolean {
  const dialogs = document.querySelectorAll('[role="dialog"]');
  return dialogs[dialogs.length - 1] === dialog;
}

/** The element Tab must go to instead of leaving the dialog; null = the browser may move. */
function wrapTarget(dialog: Element, back: boolean): HTMLElement | null {
  const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.matches(":disabled"));
  const edge = back ? items[items.length - 1] : items[0];
  const active = document.activeElement;
  if (!edge || !active || !dialog.contains(active)) return edge ?? null;
  const side = back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  return items.some((el) => active.compareDocumentPosition(el) & side) ? null : edge;
}

/**
 * Keyboard of the modal around `rootRef`: focus goes to the heading at first and after
 * each change of `focusKey`, Tab stays inside, Esc closes, focus returns to the opener.
 * Without `onClose` Esc does nothing.
 */
export function useDialogKeyboard(focusKey: string, onClose: (() => void) | undefined) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => {
    const opener = document.activeElement;
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // After the effect above, which must still see the opener focused.
  React.useEffect(() => headingRef.current?.focus(), [focusKey]);

  // Capture phase: a layer above must still be in the document when this looks for it.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialog = rootRef.current?.closest('[role="dialog"]');
      if (!dialog || !isTopDialog(dialog)) return;
      if (e.key === "Escape" && !e.isComposing) onClose?.();
      if (e.key === "Tab") {
        const target = wrapTarget(dialog, e.shiftKey);
        if (target) {
          e.preventDefault();
          target.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return { rootRef, headingRef };
}
