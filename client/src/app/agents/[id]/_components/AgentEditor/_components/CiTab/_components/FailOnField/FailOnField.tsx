/* FailOnField — the agent's "Fail CI on", saved as soon as it changes. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { SelectInput } from "@devdigest/ui";
import type { Agent, CiFailOn } from "@devdigest/shared";
import { useUpdateAgent } from "@/lib/hooks/agents";
import { ciRunsKeys } from "@/lib/hooks/ci-runs";
import { CI_FAIL_ON_VALUES } from "./constants";
import { s } from "./styles";

export function FailOnField({ agent }: { agent: Agent }) {
  const t = useTranslations("ci.failOn");
  const qc = useQueryClient();
  const update = useUpdateAgent({ agentId: agent.id, skipGlobalErrorToast: true });
  // The new value while it is saved; after a failure the agent still has the old one.
  const value = (update.isPending && update.variables.patch.ci_fail_on) || agent.ci_fail_on;

  const save = (ci_fail_on: CiFailOn) =>
    update.mutate(
      { id: agent.id, patch: { ci_fail_on } },
      {
        // "Update available" depends on it; a read that is still running is older. Also after
        // a failure: this runs for the last save only, and an earlier one may have applied.
        onSettled: async () => {
          await qc.cancelQueries({ queryKey: ciRunsKeys.all });
          await qc.invalidateQueries({ queryKey: ciRunsKeys.all });
        },
      },
    );

  return (
    <div style={s.wrap}>
      <label style={s.label}>
        <span style={s.name}>{t("label")}</span>
        <SelectInput
          value={value}
          onChange={(v) => save(v as CiFailOn)}
          options={CI_FAIL_ON_VALUES.map((v) => ({ value: v, label: t(`options.${v}`) }))}
        />
      </label>
      <div style={s.hint}>{t("hint")}</div>
      {update.isSuccess && (
        <div role="status" style={s.saved}>
          {t("saved")}
        </div>
      )}
      {update.error && (
        <div role="alert" style={s.error}>
          {t("error", { message: update.error.message })}
        </div>
      )}
    </div>
  );
}
