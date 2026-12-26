import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SeverityBadge } from "@devdigest/ui";
import type { AgentColumn, FindingGroup } from "@devdigest/shared";
import { lineLabel } from "@/components/findings";
import { shared } from "../../../../styles";
import { useColumnLabels } from "../../../../useColumnLabels";
import { s } from "./styles";

export function GroupCard({ group, columns }: { group: FindingGroup; columns: AgentColumn[] }) {
  const t = useTranslations("runs.conflicts");
  const tFinding = useTranslations("prReview.finding");
  const { name } = useColumnLabels();

  return (
    <article aria-label={group.title} style={s.card}>
      <div style={s.header}>
        <Icon.Code size={13} style={s.icon} />
        <span className="mono" style={s.place}>
          {group.file}:{lineLabel(group)}
        </span>
        <h3 style={s.title}>{group.title}</h3>
      </div>
      <ul style={s.takes}>
        {group.takes.map((take) => {
          const column = columns.find((c) => c.run_id === take.run_id);
          if (!column) return null;
          return (
            <li key={take.run_id} style={s.take}>
              <span style={shared.agentName}>{name(column)}</span>
              {take.severity ? (
                <SeverityBadge severity={take.severity} />
              ) : (
                <span style={shared.note}>{t("didNotFlag")}</span>
              )}
              {take.finding_ids.map((id) => {
                const f = column.findings.find((x) => x.id === id);
                if (!f) return null;
                return (
                  <span key={id} style={s.finding}>
                    {f.title}
                    {f.dismissed_at && <em style={s.dismissed}>{tFinding("dismissed")}</em>}
                  </span>
                );
              })}
            </li>
          );
        })}
      </ul>
    </article>
  );
}
