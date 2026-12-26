/* RunReviewDropdown — the "Run Review" button of the PR page and its list of agents.
   The choice and the launch live here, so closing the list keeps both. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useAgentChoice, useLaunchAgents } from "@/components/agent-picker";
import { useAgents } from "@/lib/hooks/agents";
import { AgentPickerPanel } from "./_components/AgentPickerPanel";
import { s } from "./styles";

interface RunReviewDropdownProps {
  prId: string;
  repoId: string;
  /** PR is already merged/closed — dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
}

export function RunReviewDropdown({ prId, repoId, warnMerged = false }: RunReviewDropdownProps) {
  const t = useTranslations("prReview.runReview");
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const panelId = React.useId();
  const agents = useAgents();
  const choice = useAgentChoice(agents.data);
  const launch = useLaunchAgents(repoId);

  React.useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    // On the document: the focus leaves the run button while it is disabled.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      rootRef.current?.querySelector("button")?.focus(); // the trigger comes first
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} style={s.root}>
      <Button
        kind="primary"
        size="sm"
        icon="Sparkles"
        iconRight="ChevronDown"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={warnMerged ? t("mergedTooltip") : undefined}
        style={warnMerged ? s.dimmed : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {t("runReview")}
      </Button>
      {open && (
        <AgentPickerPanel id={panelId} prId={prId} agents={agents} choice={choice} launch={launch} warnMerged={warnMerged} />
      )}
    </div>
  );
}
