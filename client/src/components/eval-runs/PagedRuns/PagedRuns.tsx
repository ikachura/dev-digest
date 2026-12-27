"use client";

import React from "react";
import { BusyButton } from "../BusyButton";

const MORE: React.CSSProperties = { marginTop: 12 };

interface PagedRunsProps {
  /** The table of the shown runs. */
  children: React.ReactNode;
  /** Number of the shown runs. */
  count: number;
  hasMore: boolean;
  /** The next runs are being read. */
  busy?: boolean;
  label: string;
  onMore: () => void;
}

/** A table of runs with "Show more". The button leaves with the last runs; if it had the
    focus then, the first control of the first new run takes it. */
export function PagedRuns({ children, count, hasMore, busy = false, label, onMore }: PagedRunsProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const hadFocus = React.useRef(false);
  const countBefore = React.useRef(count);

  React.useEffect(() => {
    if (hasMore) {
      countBefore.current = count;
      return;
    }
    if (!hadFocus.current) return;
    hadFocus.current = false;
    if (document.activeElement !== document.body) return;
    const rows = rootRef.current?.querySelectorAll("tbody tr") ?? [];
    const row = rows[countBefore.current] ?? rows[rows.length - 1];
    row?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }, [hasMore, count]);

  return (
    <div ref={rootRef}>
      {children}
      {hasMore && (
        <BusyButton
          kind="secondary"
          size="sm"
          style={MORE}
          busy={busy}
          onFocus={() => (hadFocus.current = true)}
          onBlur={() => (hadFocus.current = false)}
          onClick={onMore}
        >
          {label}
        </BusyButton>
      )}
    </div>
  );
}
