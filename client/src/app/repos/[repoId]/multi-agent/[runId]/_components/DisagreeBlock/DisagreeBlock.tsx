/* DisagreeBlock — what each finished agent said about every place with a finding. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Toggle } from "@devdigest/ui";
import type { AgentColumn, FindingGroup } from "@devdigest/shared";
import { runningCount } from "../../helpers";
import { shared } from "../../styles";
import { GroupCard } from "./_components/GroupCard";
import { s } from "./styles";

/** `groups` is empty in several cases, so the statuses decide first. */
function whyNothing(running: number, done: number, groups: number) {
  if (running > 0) return "later";
  if (done < 2) return "nothingToCompare";
  return groups === 0 ? "noProblems" : null;
}

export function DisagreeBlock({ columns, groups }: { columns: AgentColumn[]; groups: FindingGroup[] }) {
  const t = useTranslations("runs.conflicts");
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  const running = runningCount(columns);
  const done = columns.filter((c) => c.status === "done").length;
  const leftOut = columns.length - done - running;
  const shown = onlyConflicts ? groups.filter((g) => g.is_conflict) : groups;
  const nothing = whyNothing(running, done, groups.length);
  const note = nothing ?? (shown.length === 0 ? "empty" : null);

  return (
    <section aria-label={t("title")} style={s.root}>
      <SectionLabel
        icon="Activity"
        right={
          !nothing && (
            <span style={s.toggle}>
              <span aria-hidden>{t("onlyConflicts")}</span>
              <Toggle on={onlyConflicts} onChange={setOnlyConflicts} size={16} label={t("onlyConflicts")} />
            </span>
          )
        }
      >
        {t("title")}
      </SectionLabel>
      {leftOut > 0 && <p style={shared.note}>{t("leftOut", { count: leftOut })}</p>}
      {note ? (
        <p style={shared.note}>{t(note)}</p>
      ) : (
        shown.map((g) => (
          // A finding is in exactly one group.
          <GroupCard key={g.takes.flatMap((take) => take.finding_ids)[0]} group={g} columns={columns} />
        ))
      )}
    </section>
  );
}
