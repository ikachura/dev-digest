/* useRejectExit — rejected candidates leave the list: a just-rejected card stays
   (red) for REJECT_HOLD_MS, then slides right and collapses (REJECT_EXIT_MS) and
   is hidden. Un-rejecting during that window keeps it. Rejected candidates are
   hidden unless "Show rejected" is on. */
"use client";

import React from "react";
import { REJECT_EXIT_MS, REJECT_HOLD_MS } from "../../../constants";

export type ExitPhase = "hold" | "leaving";

export function useRejectExit() {
  const [phases, setPhases] = React.useState<Record<string, ExitPhase>>({});
  const timers = React.useRef(new Map<string, ReturnType<typeof setTimeout>[]>());

  const clear = React.useCallback((id: string) => {
    timers.current.get(id)?.forEach(clearTimeout);
    timers.current.delete(id);
    setPhases(({ [id]: _gone, ...rest }) => rest);
  }, []);

  /** Start the exit of a candidate that was just rejected. */
  const start = React.useCallback(
    (id: string) => {
      clear(id);
      setPhases((p) => ({ ...p, [id]: "hold" }));
      timers.current.set(id, [
        setTimeout(() => setPhases((p) => ({ ...p, [id]: "leaving" })), REJECT_HOLD_MS),
        setTimeout(() => clear(id), REJECT_HOLD_MS + REJECT_EXIT_MS),
      ]);
    },
    [clear],
  );

  React.useEffect(() => {
    const all = timers.current;
    return () => all.forEach((ts) => ts.forEach(clearTimeout));
  }, []);

  return { phases, start, cancel: clear };
}
