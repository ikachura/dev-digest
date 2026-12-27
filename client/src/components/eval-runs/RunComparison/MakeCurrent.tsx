"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalComparison } from "@devdigest/shared";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useMakeCurrent } from "@/lib/hooks/eval-runs";
import { formatMoment } from "@/lib/period";
import { notify } from "@/lib/toast";
import { useReturnFocus } from "../useReturnFocus";
import { s } from "./styles";

type Side = EvalComparison["left"];

/** "Make v6 current": saves the configuration of the run, without its skills, after a confirmation. */
export function MakeCurrent({ side }: { side: Side }) {
  const t = useTranslations("evalRuns.compare");
  const [asking, setAsking] = React.useState(false);
  const { agent_version: version, ran_at } = side.run;
  return (
    <>
      <Button
        size="sm"
        // Two runs can have the same prompt version.
        aria-label={t("makeCurrentOf", { version, when: formatMoment(ran_at) })}
        onClick={() => setAsking(true)}
      >
        {t("makeCurrent", { version })}
      </Button>
      {asking && <ConfirmMakeCurrent side={side} onClose={() => setAsking(false)} />}
    </>
  );
}

function ConfirmMakeCurrent({ side, onClose }: { side: Side; onClose: () => void }) {
  const t = useTranslations("evalRuns.compare");
  const { mutate, isPending, error } = useMakeCurrent();
  useReturnFocus();
  const { run, config, skills_differ_from_agent: skillsDiffer } = side;
  const names = config.skills.map((skill) => skill.name).join(", ");
  const confirm = () =>
    mutate(run.id, {
      onSuccess: (agent) => {
        notify.success(t("madeCurrent", { version: agent.version }));
        onClose();
      },
    });
  return (
    <ConfirmDialog
      title={t("confirmTitle", { version: run.agent_version })}
      confirmLabel={t("makeCurrent", { version: run.agent_version })}
      pending={isPending}
      error={error?.message}
      onConfirm={confirm}
      onCancel={onClose}
      body={
        <>
          <p style={s.text}>{t("confirmBody", { when: formatMoment(run.ran_at) })}</p>
          {skillsDiffer && <p style={s.text}>{names ? t("confirmSkills", { names }) : t("confirmNoSkills")}</p>}
        </>
      }
    />
  );
}
