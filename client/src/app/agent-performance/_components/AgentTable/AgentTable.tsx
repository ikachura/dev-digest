/* AgentTable — one row per agent, then "Deleted agents". Sorting and expanding
   work on the loaded data and send nothing. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { AgentPerfGroup, AgentPerfRow } from "@devdigest/shared";
import { AcceptRate, CostValue, RunsCount } from "@/components/agent-metrics";
import { formatDuration } from "@/lib/format";
import { formatMoment } from "@/lib/period";
import { COLUMNS, DELETED_KEY, INITIAL_SORT } from "./constants";
import { nextSort, sortAgents } from "./helpers";
import { RecentRuns } from "./_components/RecentRuns";
import { s } from "./styles";

interface AgentTableProps {
  agents: AgentPerfRow[];
  deleted: AgentPerfGroup | null;
  /** The chosen period as address parameters, kept in the links to an agent. */
  search: string;
}

export function AgentTable({ agents, deleted, search }: AgentTableProps) {
  const t = useTranslations("agentPerformance.table");
  const [sort, setSort] = React.useState(INITIAL_SORT);
  const [open, setOpen] = React.useState<ReadonlySet<string>>(new Set());
  const idBase = React.useId();

  const rows = [
    ...sortAgents(agents, sort).map((a) => ({
      key: a.agent_id,
      name: a.agent_name,
      href: `/agents/${encodeURIComponent(a.agent_id)}?tab=stats&${search}` as string | null,
      group: a as AgentPerfGroup,
    })),
    // Added after sorting: always last.
    ...(deleted ? [{ key: DELETED_KEY, name: t("deletedAgents"), href: null, group: deleted }] : []),
  ];

  const toggle = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    setOpen(next);
  };

  return (
    <div style={s.wrapper}>
      <table aria-label={t("label")} style={s.table}>
        <thead>
          <tr style={s.headRow}>
            {COLUMNS.map(({ label, sort: key }) => {
              const dir = key === sort.key ? sort.dir : null;
              const SortIcon = dir === "asc" ? Icon.ArrowUp : dir === "desc" ? Icon.ArrowDown : Icon.ChevronsUpDown;
              return (
                <th
                  key={label}
                  scope="col"
                  style={s.th}
                  aria-sort={dir ? (dir === "asc" ? "ascending" : "descending") : undefined}
                >
                  {key ? (
                    <button type="button" style={s.sortButton(!!dir)} onClick={() => setSort(nextSort(sort, key))}>
                      {t(label)}
                      <SortIcon size={12} aria-hidden />
                    </button>
                  ) : (
                    t(label)
                  )}
                </th>
              );
            })}
            <th scope="col" style={s.th} aria-label={t("actions")} />
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, name, href, group }) => {
            const hasRuns = group.runs > 0;
            const expanded = hasRuns && open.has(key);
            const runsId = `${idBase}-${key}`;
            const Chevron = expanded ? Icon.ChevronDown : Icon.ChevronRight;
            return (
              <React.Fragment key={key}>
                <tr>
                  <th scope="row" style={s.nameCell}>
                    <div style={s.nameLine}>
                      {hasRuns ? (
                        <button
                          type="button"
                          style={s.expand}
                          aria-label={t("lastRuns", { name })}
                          aria-expanded={expanded}
                          aria-controls={expanded ? runsId : undefined}
                          onClick={() => toggle(key)}
                        >
                          <Chevron size={14} aria-hidden />
                        </button>
                      ) : (
                        <span style={s.expand} />
                      )}
                      <div style={s.nameText}>
                        {href ? (
                          <Link href={href} style={s.name}>
                            {name}
                          </Link>
                        ) : (
                          <span style={s.name}>{name}</span>
                        )}
                        {!hasRuns && <div style={s.noRuns}>{t("noRuns")}</div>}
                      </div>
                    </div>
                  </th>
                  <td style={s.td}>
                    <RunsCount metrics={group} />
                  </td>
                  <td style={s.td}>
                    <CostValue value={group.avg_cost_usd} estimated={group.estimated_cost_usd !== null} />
                  </td>
                  <td className="tnum" style={s.td}>
                    {formatDuration(group.avg_duration_ms)}
                  </td>
                  <td style={s.td}>{hasRuns ? <AcceptRate metrics={group} /> : "—"}</td>
                  <td style={s.lastRun}>{group.last_run_at ? formatMoment(group.last_run_at) : "—"}</td>
                  <td style={s.td}>
                    {href && (
                      <Link href={href} aria-label={t("viewAgent", { name })} style={s.view}>
                        {t("view")}
                      </Link>
                    )}
                  </td>
                </tr>
                {expanded && (
                  <tr id={runsId}>
                    <td colSpan={COLUMNS.length + 1} style={s.runsCell}>
                      <RecentRuns runs={group.recent_runs} />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
