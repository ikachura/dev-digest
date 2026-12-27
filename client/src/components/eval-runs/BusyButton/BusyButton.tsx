"use client";

import React from "react";
import { Button, Icon } from "@devdigest/ui";

interface BusyButtonProps extends React.ComponentProps<typeof Button> {
  /** Its own action is going on: looks disabled and ignores clicks. */
  busy: boolean;
  /** Shows a turning icon while busy. */
  spinning?: boolean;
}

/** A button that keeps the focus while it is busy: a browser takes the focus away from a
    `disabled` one. For "not possible now" use `disabled`. */
export function BusyButton({ busy, spinning = false, icon, style, onClick, children, ...rest }: BusyButtonProps) {
  const spins = busy && spinning;
  return (
    <Button
      {...rest}
      icon={spins ? undefined : icon}
      aria-disabled={busy || undefined}
      style={busy ? { ...style, opacity: 0.6, cursor: "not-allowed" } : style}
      onClick={busy ? undefined : onClick}
    >
      {spins && <Icon.RefreshCw size={15} aria-hidden style={{ animation: "ddspin 1s linear infinite" }} />}
      {children}
    </Button>
  );
}
