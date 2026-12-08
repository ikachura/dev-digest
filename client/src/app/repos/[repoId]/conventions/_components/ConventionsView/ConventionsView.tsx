/* ConventionsView — /repos/:repoId/conventions. Runs the extractor (one model
   call on code-picked files), lists the grounded candidates (accept / reject /
   edit each) and opens CreateSkillModal with the accepted ones. A rejected
   candidate slides out of the list (useRejectExit); "Show rejected" brings
   them back.
   States: loading · load error · empty (never scanned) · scanning · extraction
   error banner · list. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, IconBtn, Skeleton } from "@devdigest/ui";
import type { ConventionStatus, ExtractConventionsResult, Skill } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useConventions, useExtractConventions, useUpdateConvention } from "@/lib/hooks/conventions";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { ApiError } from "@/lib/api";
import { SKELETON_CARDS } from "../../constants";
import { ConventionCard } from "../ConventionCard";
import { CreateSkillModal } from "../CreateSkillModal";
import { useRejectExit } from "./hooks/useRejectExit";
import { s } from "./styles";

export function ConventionsView() {
  const t = useTranslations("conventions.page");
  const format = useFormatter();
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const list = useConventions(repoId);
  const extract = useExtractConventions(repoId);
  const update = useUpdateConvention(repoId);
  const [lastRun, setLastRun] = React.useState<ExtractConventionsResult | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [created, setCreated] = React.useState<Skill | null>(null);
  const [showRejected, setShowRejected] = React.useState(false);
  const exit = useRejectExit();

  const repoName = activeRepo?.name ?? t("repoFallback");
  const crumb = [{ label: t("crumbLab") }, { label: t("crumbConventions") }];
  const items = list.data?.items ?? [];
  const lastScan = list.data?.last_scan_at;
  const accepted = items.filter((c) => c.status === "accepted");
  const rejectedCount = items.filter((c) => c.status === "rejected").length;
  const visible = items.filter((c) => c.status !== "rejected" || showRejected || exit.phases[c.id]);

  const setStatus = (id: string, status: ConventionStatus) => {
    update.mutate({ id, patch: { status } });
    if (status === "rejected" && !showRejected) exit.start(id);
    else exit.cancel(id);
  };

  const run = () => {
    setCreated(null);
    setShowRejected(false);
    extract.mutate(undefined, { onSuccess: setLastRun });
  };

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const subtitle = lastScan
    ? `${t("candidateCount", { count: items.length })} · ${t("lastScan", { when: format.relativeTime(new Date(lastScan), new Date()) })}`
    : t("subtitle");

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <header style={s.header}>
          <div>
            <h1 style={s.title}>
              {t("headingPrefix")}
              <span className="mono" style={s.repo}>
                {repoName}
              </span>
            </h1>
            <p style={s.subtitle}>{subtitle}</p>
          </div>
        </header>

        {extract.error && (
          <div role="alert" style={s.banner("error")}>
            <strong>{t("extractionFailed")}</strong>
            <span style={s.bannerText}>
              {extract.error instanceof ApiError ? extract.error.message : String(extract.error)}
            </span>
          </div>
        )}
        {lastRun && !extract.isPending && !extract.error && (
          <div role="status" style={s.banner("info")}>
            <span style={s.bannerText}>
              {t("scanSummary", { files: lastRun.sampled_files.length, dropped: lastRun.dropped })}
            </span>
            <IconBtn icon="X" label={t("dismissSummary")} onClick={() => setLastRun(null)} />
          </div>
        )}
        {created && (
          <div role="status" style={s.banner("ok")}>
            <span style={s.bannerText}>{t("skillCreated", { name: created.name })}</span>
            <Link href={`/skills?skill=${created.id}`} style={s.bannerLink}>
              {t("openSkills")} →
            </Link>
          </div>
        )}

        {list.isLoading ? (
          <div style={s.stack}>
            {Array.from({ length: SKELETON_CARDS }).map((_, i) => (
              <Skeleton key={i} height={160} />
            ))}
          </div>
        ) : list.isError ? (
          <ErrorState
            title={t("loadError")}
            body={list.error instanceof ApiError ? list.error.message : undefined}
            onRetry={() => list.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon="ListChecks"
            title={t("empty.title")}
            body={t("empty.body")}
            cta={extract.isPending ? t("scanning") : t("empty.cta")}
            onCta={run}
            ctaLoading={extract.isPending}
          />
        ) : (
          <>
            <div style={s.toolbar}>
              <span style={s.count}>{t("acceptedCount", { accepted: accepted.length, total: items.length })}</span>
              <div style={s.toolbarActions}>
                {rejectedCount > 0 && (
                  <Button
                    kind="ghost"
                    size="sm"
                    icon={showRejected ? "EyeOff" : "Eye"}
                    aria-pressed={showRejected}
                    onClick={() => setShowRejected((v) => !v)}
                  >
                    {showRejected ? t("hideRejected") : t("showRejected", { count: rejectedCount })}
                  </Button>
                )}
                <Button kind="secondary" icon="RefreshCw" loading={extract.isPending} onClick={run} disabled={extract.isPending}>
                  {extract.isPending ? t("scanning") : t("rescan")}
                </Button>
                <Button kind="primary" icon="Sparkles" disabled={accepted.length === 0} onClick={() => setModalOpen(true)}>
                  {t("createSkill")}
                </Button>
              </div>
            </div>
            {visible.length === 0 && <p style={s.allDecided}>{t("allDecided")}</p>}
            <div style={s.list}>
              {visible.map((c) => (
                <div key={c.id} style={s.slot(exit.phases[c.id] === "leaving")} data-exit={exit.phases[c.id]}>
                  <div style={s.slotInner}>
                    <div style={s.slotCard(exit.phases[c.id] === "leaving")}>
                      <ConventionCard
                        convention={c}
                        repoFullName={activeRepo?.full_name}
                        branch={activeRepo?.default_branch}
                        busy={update.isPending && update.variables?.id === c.id}
                        onStatus={(status) => setStatus(c.id, status)}
                        onRule={(rule) => update.mutateAsync({ id: c.id, patch: { rule } })}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {modalOpen && (
        <CreateSkillModal
          repoId={repoId}
          repoFullName={activeRepo?.full_name ?? repoName}
          accepted={accepted}
          onClose={() => setModalOpen(false)}
          onCreated={(skill) => {
            setModalOpen(false);
            setCreated(skill);
          }}
        />
      )}
    </AppShell>
  );
}
