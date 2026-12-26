"use client";

import React from "react";
import type { Agent } from "@devdigest/shared";

/**
 * Which agents to run. Until the user changes it: `initialIds` if given, else every
 * enabled agent. Ids of agents that do not exist are dropped. Keep it in the component
 * that outlives the list, so that closing the list or a failed launch keeps the choice.
 */
export function useAgentChoice(agents: readonly Agent[] | undefined, initialIds?: readonly string[]) {
  const [picked, setPicked] = React.useState<readonly string[] | null>(null);
  const all = agents ?? [];
  const enabled = all.filter((a) => a.enabled).map((a) => a.id);
  const wanted = picked ?? initialIds ?? enabled;
  /** Ids of the checked agents, in the order of the list. */
  const chosen = all.map((a) => a.id).filter((id) => wanted.includes(id));
  const isChosen = (id: string) => chosen.includes(id);

  return {
    chosen,
    isChosen,
    toggle: (id: string) => setPicked(isChosen(id) ? chosen.filter((c) => c !== id) : [...chosen, id]),
    clear: () => setPicked([]),
    /** Checks all enabled agents; a disabled one stays as the user left it. */
    selectAll: () => setPicked([...chosen, ...enabled]),
  };
}
