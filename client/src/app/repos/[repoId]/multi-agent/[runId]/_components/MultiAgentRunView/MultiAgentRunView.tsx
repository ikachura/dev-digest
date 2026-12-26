/* MultiAgentRunView — the results of one multi-agent run (SPEC-08): its states, the
   view in the address and the trace drawer. It reads again by itself while an agent
   runs. It only reads saved data, so the app frame must not sync pull requests here. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { MultiAgentRun } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RunTraceDrawer } from "@/components/run-trace";
import { useMultiAgentRun } from "@/lib/hooks/multi-agent";
import { useRefreshOnAgentEnd } from "@/lib/hooks/useRefreshOnAgentEnd";
import { useActiveRepo } from "@/lib/repo-context";
import type { View } from "../../constants";
import { isMissingRun, runningCount } from "../../helpers";
import { shared } from "../../styles";
import { useColumnLabels } from "../../useColumnLabels";
import { AgentColumns } from "../AgentColumns";
import { AgentTabs } from "../AgentTabs";
import { DisagreeBlock } from "../DisagreeBlock";
import { RunHeader } from "../RunHeader";
import { s } from "./styles";

export function MultiAgentRunView() {
  const t = useTranslations("runs.page");
  const { repoId, runId } = useParams<{ repoId: string; runId: string }>();
  const { data, error, isError, refetch } = useMultiAgentRun(runId);
  useRefreshOnAgentEnd(data?.pr_id, data ? runningCount(data.columns) : 0);
  // Before `data`: the last answer stays in the cache after the run was deleted.
  const missing = isMissingRun(error) || (!!data && data.repo_id !== repoId);
  const run = missing ? undefined : data;

  const crumb = [{ label: t("title") }, ...(run ? [{ label: `#${run.pr_number}`, mono: true }] : [])];

  let body: React.ReactNode;
  if (missing) {
    body = (
      <EmptyState
        icon="Users"
        title={t("notFound.title")}
        body={
          <>
            {t("notFound.body")}
            <Link href={`/repos/${repoId}/multi-agent/configure`} style={s.link}>
              {t("notFound.cta")}
            </Link>
          </>
        }
      />
    );
  } else if (run) {
    body = (
      <>
        {isError && (
          <div role="alert" style={s.notice}>
            {t("notRefreshed")}
          </div>
        )}
        <RunResults run={run} />
      </>
    );
  } else if (isError) {
    body = (
      <ErrorState
        title={t("errorTitle")}
        body={t("errorBody")}
        retryLabel={t("retry")}
        onRetry={() => void refetch()}
      />
    );
  } else {
    body = (
      <div role="status" style={s.loading}>
        <span style={shared.srOnly}>{t("loading")}</span>
        <Skeleton height={64} />
        <Skeleton height={280} />
        <Skeleton height={120} />
      </div>
    );
  }

  return (
    <AppShell crumb={crumb} syncPulls={false}>
      <div style={s.page}>{body}</div>
    </AppShell>
  );
}

function RunResults({ run }: { run: MultiAgentRun }) {
  const router = useRouter();
  const search = useSearchParams();
  const { activeRepo } = useActiveRepo();
  const { name, status } = useColumnLabels();
  const [openFindingId, setOpenFindingId] = React.useState<string | null>(null);
  const [traceRunId, setTraceRunId] = React.useState<string | null>(null);

  const { columns } = run;
  // The address can be written by hand: an unknown view or agent has a default.
  const view: View = search.get("view") === "tabs" ? "tabs" : "columns";
  const active = columns.find((c) => c.run_id === search.get("agent")) ?? columns[0];
  const traced = columns.find((c) => c.run_id === traceRunId);

  const show = (next: View, agentRunId = active?.run_id, findingId: string | null = null) => {
    setOpenFindingId(findingId);
    const sp = new URLSearchParams({ view: next });
    if (next === "tabs" && agentRunId) sp.set("agent", agentRunId);
    router.replace(`/repos/${run.repo_id}/multi-agent/${run.id}?${sp}`, { scroll: false });
  };

  return (
    <>
      {/* Not announced at first; read out as a whole when a status changes. */}
      <div aria-live="polite" aria-atomic="true" style={shared.srOnly}>
        {columns.map((c) => `${name(c)}: ${status(c)}`).join(", ")}
      </div>
      <RunHeader run={run} view={view} onView={(v) => show(v)} />
      {view === "tabs" && active ? (
        <AgentTabs
          columns={columns}
          active={active}
          onAgent={(id) => show("tabs", id)}
          openFindingId={openFindingId}
          onOpenTrace={setTraceRunId}
          prId={run.pr_id}
          repoFullName={activeRepo?.full_name ?? null}
          commitSha={run.commit_sha}
        />
      ) : (
        <AgentColumns
          columns={columns}
          onOpenFinding={(id, findingId) => show("tabs", id, findingId)}
          onOpenTrace={setTraceRunId}
        />
      )}
      <DisagreeBlock columns={columns} groups={run.groups} />
      {traced && (
        <RunTraceDrawer
          runId={traced.run_id}
          agentName={name(traced)}
          prNumber={run.pr_number}
          running={traced.status === "running"}
          findings={traced.status === "done" ? traced.findings : null}
          onClose={() => setTraceRunId(null)}
        />
      )}
    </>
  );
}
