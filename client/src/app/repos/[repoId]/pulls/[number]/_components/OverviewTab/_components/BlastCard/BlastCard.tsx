/* BlastCard — PR Overview card "what else can this diff affect?" (HW04): totals,
   then changed symbols → direct callers → endpoints/crons as a tree or a graph.
   The server reads a ready index of the DEFAULT BRANCH, so the basis line names
   the commit and links point to it.
   States, in order: loading · load error (only without data — a failed background
   refetch keeps the map) · no files · no index (impact unknown, never "none") ·
   no symbols · no callers · map; an incomplete index adds a notice to the last three. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Card, SectionLabel, Skeleton } from "@devdigest/ui";
import type { BlastRadius } from "@devdigest/shared";
import { useBlastRadius } from "@/lib/hooks/blast";
import { SHORT_SHA, type BlastViewMode } from "./constants";
import { blastView } from "./helpers";
import { BlastGraph } from "./_components/BlastGraph";
import { BlastStats } from "./_components/BlastStats";
import { BlastTree } from "./_components/BlastTree";
import { IndexNotice } from "./_components/IndexNotice";
import { PriorPulls } from "./_components/PriorPulls";
import { SymbolList } from "./_components/SymbolList";
import { ViewToggle } from "./_components/ViewToggle";
import { s } from "./styles";

interface BlastCardProps {
  prId: string | null;
  repoId: string;
  repoFullName: string | null;
  headSha: string;
  /** False while the PR detail (which rewrites the stored files) is fetching. */
  filesReady: boolean;
  hasClone: boolean;
}

export function BlastCard({ prId, repoId, repoFullName, headSha, filesReady, hasClone }: BlastCardProps) {
  const t = useTranslations("blast");
  const query = useBlastRadius(prId, { headSha, ready: filesReady });
  if (!prId) return null;

  const { data } = query;
  return (
    <section aria-label={t("title")} aria-busy={query.isPending}>
      <Card style={s.card}>
        <div style={s.header}>
          <SectionLabel icon="Workflow">{t("title")}</SectionLabel>
        </div>
        {query.isPending ? (
          <div role="status" style={s.skeletonStack}>
            <p style={s.text}>{t("loading")}</p>
            <Skeleton height={28} />
            <Skeleton height={14} width="80%" />
            <Skeleton height={14} width="65%" />
            <Skeleton height={28} />
            <Skeleton height={14} width="70%" />
          </div>
        ) : !data ? (
          <div role="alert" style={s.notice("error")}>
            <span style={s.noticeText}>{t("loadError")}</span>
            <Button
              kind="secondary"
              size="sm"
              icon="RefreshCw"
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {t("retry")}
            </Button>
          </div>
        ) : (
          <>
            {data.degraded && (
              <IndexNotice
                repoId={repoId}
                noIndex={data.totals == null}
                reason={data.reason}
                hasClone={hasClone}
              />
            )}
            <BlastBody data={data} repoFullName={repoFullName} />
          </>
        )}
        {/* Own request: it shows even when the map is loading, failed or unknown. */}
        <PriorPulls prId={prId} repoFullName={repoFullName} headSha={headSha} ready={filesReady} />
      </Card>
    </section>
  );
}

/** Everything below the notice for a loaded payload. */
function BlastBody({ data, repoFullName }: { data: BlastRadius; repoFullName: string | null }) {
  const t = useTranslations("blast");
  const [mode, setMode] = React.useState<BlastViewMode>("tree");
  const view = blastView(data);

  if (view === "noFiles") return <p style={s.text}>{t("noFiles")}</p>;
  if (view === "noIndex") return null; // IndexNotice says it all

  const noCallers = t("noDownstream", { count: data.changed_symbols.length });
  return (
    <>
      <div style={s.statRow}>
        {data.totals && <BlastStats totals={data.totals} />}
        {view === "map" && <ViewToggle value={mode} onChange={setMode} />}
      </div>
      {view === "noSymbols" && <p style={s.text}>{t("noSymbols")}</p>}
      {view === "noCallers" && (
        <>
          <p style={s.text}>{noCallers}</p>
          <SymbolList symbols={data.changed_symbols} label={noCallers} />
        </>
      )}
      {view === "map" && (
        <>
          {/* Hidden, not unmounted: expanded rows survive a look at the graph. */}
          <div hidden={mode !== "tree"}>
            <BlastTree data={data} repoFullName={repoFullName} />
          </div>
          {mode === "graph" && <BlastGraph data={data} repoFullName={repoFullName} />}
        </>
      )}
      <p style={s.muted}>
        {data.indexed_sha ? t("basis", { sha: data.indexed_sha.slice(0, SHORT_SHA) }) : t("basisNoSha")}
      </p>
    </>
  );
}
