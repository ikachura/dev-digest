/* RunAgentsButton — starts the chosen agents on a PR. Says why it can't start more
   than MAX_AGENTS, and shows the error of a failed launch right below. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { MAX_AGENTS } from "../constants";
import type { AgentLaunch } from "../useLaunchAgents";
import { s } from "./styles";

interface RunAgentsButtonProps {
  /** Null while no PR is chosen. */
  prId: string | null;
  agentIds: string[];
  launch: AgentLaunch;
  full?: boolean;
}

export function RunAgentsButton({ prId, agentIds, launch, full }: RunAgentsButtonProps) {
  const t = useTranslations("prReview.runReview");
  const limitId = React.useId();
  const tooMany = agentIds.length > MAX_AGENTS;
  return (
    <div style={s.root}>
      <Button
        kind="primary"
        icon="Users"
        full={full}
        loading={launch.pending}
        disabled={!prId || agentIds.length === 0 || tooMany}
        aria-describedby={tooMany ? limitId : undefined}
        onClick={() => prId && launch.launch(prId, agentIds)}
      >
        {t("runSelected", { count: agentIds.length })}
      </Button>
      {tooMany && (
        <div id={limitId} role="status" style={s.limit}>
          {t("limit", { max: MAX_AGENTS })}
        </div>
      )}
      {launch.error && (
        <div role="alert" style={s.error}>
          {t("launchFailed", { message: launch.error.message })}
        </div>
      )}
    </div>
  );
}
