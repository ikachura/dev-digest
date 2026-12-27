"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, CategoryTag, SeverityBadge, type IconName } from "@devdigest/ui";
import type { EvalCaseSummary } from "@devdigest/shared";
import { BusyButton } from "@/components/eval-runs";
import type { CaseToDelete } from "../DeleteCaseDialog";
import { s } from "./styles";

const LOOK: Record<EvalCaseSummary["state"], { color: string; bg: string; icon: IconName }> = {
  passed: { color: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle" },
  incomplete: { color: "var(--warn)", bg: "var(--warn-bg)", icon: "AlertTriangle" },
  never_run: { color: "var(--text-secondary)", bg: "var(--bg-hover)", icon: "Clock" },
};

/** "1", "0–2" over the trials, or "—" without a result. */
const formatGot = (got: EvalCaseSummary["got"]) =>
  got === null ? "—" : got[0] === got[1] ? String(got[0]) : `${got[0]}–${got[1]}`;

interface CaseListProps {
  cases: EvalCaseSummary[];
  /** A run is being started or is in progress. */
  runBusy: boolean;
  /** Id of the text that says why a run is not possible. */
  runDescribedBy?: string;
  onRun: (caseId: string) => void;
  onEdit: (caseId: string) => void;
  onDelete: (target: CaseToDelete) => void;
}

export function CaseList({ cases, ...actions }: CaseListProps) {
  return (
    <ul style={s.list}>
      {cases.map((evalCase) => (
        <CaseRow key={evalCase.id} evalCase={evalCase} {...actions} />
      ))}
    </ul>
  );
}

function CaseRow({
  evalCase,
  runBusy,
  runDescribedBy,
  onRun,
  onEdit,
  onDelete,
}: Omit<CaseListProps, "cases"> & { evalCase: EvalCaseSummary }) {
  const t = useTranslations("agents.evals");
  const nameId = React.useId();
  const { id, name, severity, category, state } = evalCase;
  return (
    <li aria-labelledby={nameId} style={s.row}>
      <div style={s.main}>
        <span id={nameId} title={name} style={s.name}>
          {name}
        </span>
        <div style={s.details}>
          <span className="tnum">
            {t("expectedGot", { expected: evalCase.expected, got: formatGot(evalCase.got) })}
          </span>
          {evalCase.is_empty ? (
            <span className="mono">{t("empty")}</span>
          ) : (
            <>
              {severity && <SeverityBadge severity={severity} />}
              {category && <CategoryTag category={category} />}
            </>
          )}
        </div>
      </div>
      <div style={s.state}>
        <Badge {...LOOK[state]}>{t(`state.${state}`)}</Badge>
        {evalCase.changed && <span style={s.changed}>{t("changed")}</span>}
      </div>
      <div style={s.buttons}>
        <BusyButton
          size="sm"
          icon="Play"
          busy={runBusy}
          aria-describedby={runDescribedBy}
          aria-label={t("runCase", { name })}
          onClick={() => onRun(id)}
        >
          {t("run")}
        </BusyButton>
        <Button size="sm" icon="Edit" aria-label={t("editCase", { name })} onClick={() => onEdit(id)}>
          {t("edit")}
        </Button>
        <Button
          kind="danger"
          size="sm"
          icon="Trash"
          aria-label={t("deleteCase", { name })}
          onClick={() => onDelete({ id, name })}
        >
          {t("delete")}
        </Button>
      </div>
    </li>
  );
}
