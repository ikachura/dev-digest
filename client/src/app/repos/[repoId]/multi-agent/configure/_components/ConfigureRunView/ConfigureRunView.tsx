/* ConfigureRunView — choose a PR and the agents, then start a multi-agent run
   (SPEC-08 AC-2 to AC-7). `pr` and `agents` of the address are only the first values. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Icon, SelectInput, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { RunAgentsButton, summarizeEstimates, useAgentChoice, useLaunchAgents } from "@/components/agent-picker";
import { ApiError } from "@/lib/api";
import { formatDuration, formatUsd } from "@/lib/format";
import { useAgents } from "@/lib/hooks/agents";
import { usePulls } from "@/lib/hooks/core";
import { useRunEstimates } from "@/lib/hooks/multi-agent";
import { sortPullsByUpdated } from "@/lib/pulls-order";
import { useRepoNotFound } from "@/lib/repo-context";
import { AgentCards } from "./_components/AgentCards";
import { s } from "./styles";

export function ConfigureRunView() {
  const t = useTranslations("prReview.configureRun");
  const tRun = useTranslations("prReview.runReview");
  const { repoId } = useParams<{ repoId: string }>();
  const search = useSearchParams();
  const [first] = React.useState(() => ({
    pr: search.get("pr") ?? "",
    agents: search.get("agents")?.split(",") ?? undefined,
  }));
  const [prId, setPrId] = React.useState(first.pr);
  const repoNotFound = useRepoNotFound(repoId);
  const pulls = usePulls(repoId);
  const agents = useAgents();
  const estimates = useRunEstimates();
  const choice = useAgentChoice(agents.data, first.agents);
  const launch = useLaunchAgents(repoId);

  const options = sortPullsByUpdated(pulls.data ?? [], "newest").flatMap((p) => (p.id ? [{ ...p, id: p.id }] : []));
  const pr = options.find((p) => p.id === prId);
  const merged = pr?.status === "merged" || pr?.status === "closed";
  const total = summarizeEstimates(choice.chosen, estimates.data);
  // A failed first load replaces the page; a failed later read keeps what is shown.
  const failed = [pulls, agents].filter((q) => q.isError && !q.data);
  const stale = [pulls, agents, estimates].some((q) => q.isError && q.data);

  const content = () => {
    if (failed.length > 0) {
      const error = failed[0]!.error;
      return (
        <ErrorState
          title={t("errorTitle")}
          body={error instanceof ApiError ? error.message : t("errorBody")}
          onRetry={() => failed.forEach((q) => void q.refetch())}
        />
      );
    }
    if (!pulls.data || !agents.data) {
      return (
        <div role="status" aria-label={t("loading")} style={s.stack}>
          <Skeleton height={40} />
          <Skeleton height={200} />
        </div>
      );
    }
    return (
      <>
        {stale && (
          <div role="status" style={s.notice}>
            {t("refreshFailed")}
          </div>
        )}

        <Step number={1}>
          {options.length === 0 ? (
            <>
              <h2 style={s.stepTitle()}>{t("pullRequest")}</h2>
              <p style={s.text}>
                {t("noPrs")} ·{" "}
                <Link href={`/repos/${repoId}/pulls`} style={s.link}>
                  {t("toPulls")}
                </Link>
              </p>
            </>
          ) : (
            <label style={s.field}>
              <span style={s.stepTitle()}>{t("pullRequest")}</span>
              <SelectInput
                mono={false}
                iconRight="ChevronDown"
                value={pr?.id ?? ""}
                onChange={(id) => {
                  setPrId(id);
                  launch.clearError();
                }}
                options={[
                  { value: "", label: t("selectPr") },
                  ...options.map((p) => ({ value: p.id, label: t("prOption", { number: p.number, title: p.title }) })),
                ]}
              />
            </label>
          )}
        </Step>

        <Step number={2} waiting={!pr}>
          <div style={s.stepHead}>
            <h2 style={s.stepTitle(!pr)}>{t("agents")}</h2>
            {pr && agents.data.length > 0 && (
              <button type="button" style={s.selectAll} onClick={choice.selectAll}>
                {t("selectAll")}
              </button>
            )}
          </div>
          {agents.data.length === 0 ? (
            <div style={s.empty}>
              <EmptyState
                icon="Cpu"
                title={t("noAgentsTitle")}
                body={
                  <Link href="/agents" style={s.link}>
                    {tRun("noAgents")}
                  </Link>
                }
              />
            </div>
          ) : pr ? (
            <AgentCards agents={agents.data} estimates={estimates.data} choice={choice} />
          ) : (
            <div style={s.empty}>
              <EmptyState icon="GitPullRequest" title={t("pickFirstTitle")} body={t("pickFirstBody")} />
            </div>
          )}
        </Step>

        {merged && (
          <div style={s.warning}>
            <Icon.AlertTriangle size={13} style={{ color: "var(--warn)", flexShrink: 0 }} />
            {tRun("mergedWarning")}
          </div>
        )}

        <div style={s.actions}>
          <RunAgentsButton prId={pr?.id ?? null} agentIds={choice.chosen} launch={launch} />
          {pr && (
            <div className="mono" style={s.totals}>
              <span>
                {t("total", {
                  time: formatDuration(total.durationMs),
                  cost: formatUsd(total.costUsd, { estimated: total.estimated }),
                })}
              </span>
              {total.missing > 0 && <span>{t("missing", { count: total.missing })}</span>}
            </div>
          )}
        </div>
      </>
    );
  };

  return (
    <AppShell crumb={[{ label: t("root"), href: `/repos/${repoId}/multi-agent` }, { label: t("breadcrumb") }]}>
      {repoNotFound ? (
        <RepoNotFound />
      ) : (
        <div style={s.page}>
          <h1 style={s.h1}>{t("title")}</h1>
          <p style={s.subtitle}>{t("subtitle")}</p>
          {content()}
        </div>
      )}
    </AppShell>
  );
}

/** One numbered step. The number is decoration: the title names the step. */
function Step({ number, waiting = false, children }: { number: number; waiting?: boolean; children: React.ReactNode }) {
  return (
    <div style={s.step}>
      <span aria-hidden="true" className="tnum" style={s.stepNumber(waiting)}>
        {number}
      </span>
      <div style={s.stepBody}>{children}</div>
    </div>
  );
}
