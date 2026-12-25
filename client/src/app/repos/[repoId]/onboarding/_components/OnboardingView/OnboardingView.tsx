/* OnboardingView — /repos/:repoId/onboarding (SPEC-02). The saved tour of a
   repository: contents on the left, banners and five sections on the right.
   States: unknown repository · loading · load error · no tour (Generate, or why it is
   not possible) · tour. A generation is shown in every open tab. */
"use client";

import React from "react";
import { useParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { Onboarding, OnboardingState } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useGenerateOnboarding, useOnboarding } from "@/lib/hooks/onboarding";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { SECTIONS, sectionId, TourSections } from "../TourSections";
import { s } from "./styles";

export function OnboardingView() {
  const t = useTranslations("onboarding");
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);

  const crumb = [
    ...(activeRepo ? [{ label: activeRepo.full_name, mono: true }] : []),
    { label: t("title") },
  ];

  return (
    <AppShell crumb={crumb}>
      {/* Keyed: an error of one repository must not show up in another. */}
      {repoNotFound ? <RepoNotFound /> : <Tour key={repoId} repoId={repoId} />}
    </AppShell>
  );
}

function Tour({ repoId }: { repoId: string }) {
  const t = useTranslations("onboarding");
  const { activeRepo } = useActiveRepo();
  const query = useOnboarding(repoId);
  const generate = useGenerateOnboarding(repoId);
  const state = query.data;

  // Only a failed first load blocks the page: a failed background refetch keeps the tour.
  if (!state) {
    if (query.error) {
      return <ErrorState title={t("loadErrorTitle")} body={query.error.message} onRetry={() => query.refetch()} />;
    }
    return (
      <div style={s.loading} role="status" aria-busy="true" aria-label={t("loading")}>
        <Skeleton height={36} width="40%" />
        <Skeleton height={220} />
        <Skeleton height={160} />
      </div>
    );
  }

  const { tour } = state;
  const generating = generate.isPending || state.generating;
  // After a broken connection the generation may still have ended well.
  const finishedLater = tour && Date.parse(tour.generated_at) > generate.submittedAt;
  const requestError = !generating && !finishedLater ? generate.error : null;
  const start = () => generate.mutate();

  if (!tour) {
    return (
      <>
        {requestError && <RequestError message={requestError.message} />}
        {state.unavailable ? (
          <EmptyState icon="Boxes" title={t("unavailable.title")} body={t(`reason.${state.unavailable}`)} />
        ) : (
          <EmptyState
            icon="Boxes"
            title={t("generate.title")}
            body={generating ? t("generatingNote") : t("generate.body")}
            cta={generating ? t("generating") : t("generate.cta")}
            onCta={start}
            ctaLoading={generating}
          />
        )}
      </>
    );
  }

  return (
    <div style={s.page}>
      <nav aria-label={t("contents")} style={s.contents}>
        <p style={s.contentsTitle}>{t("contents")}</p>
        <ul style={s.contentsList}>
          {SECTIONS.map((key) => (
            <li key={key}>
              <a href={`#${sectionId(key)}`} style={s.contentsLink}>
                {t(`sections.${key}`)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div style={s.main}>
        <header style={s.header}>
          <div>
            <h1 style={s.title}>
              {t("headingPrefix")}
              <span className="mono" style={s.repo}>
                {activeRepo?.name ?? t("repoFallback")}
              </span>
            </h1>
            <Subtitle tour={tour} />
          </div>
          <Button icon="RefreshCw" loading={generating} onClick={start}>
            {generating ? t("generating") : t("regenerate")}
          </Button>
        </header>
        {requestError && <RequestError message={requestError.message} />}
        <Banners tour={tour} state={state} generating={generating} />
        <TourSections tour={tour} repoFullName={activeRepo?.full_name} />
      </div>
    </div>
  );
}

function Subtitle({ tour }: { tour: Onboarding }) {
  const t = useTranslations("onboarding.subtitle");
  const format = useFormatter();
  const source = tour.index ? t("index", { files: tour.index.files }) : t("clone");
  const when = format.relativeTime(new Date(tour.generated_at), new Date());
  return <p style={s.subtitle}>{`${source} · ${t("when", { when })}`}</p>;
}

function RequestError({ message }: { message: string }) {
  const t = useTranslations("onboarding.banner");
  return (
    <div role="alert" style={s.banner("error")}>
      <strong>{t("requestError")}</strong>
      <div style={s.bannerNote}>{message}</div>
    </div>
  );
}

function Banners({
  tour,
  state,
  generating,
}: {
  tour: Onboarding;
  state: OnboardingState;
  generating: boolean;
}) {
  const t = useTranslations("onboarding");
  const { index } = tour;
  return (
    <>
      {generating && (
        <div role="status" style={s.banner("info")}>
          {t("generatingNote")}
        </div>
      )}
      {!generating && state.failure && (
        <div role="alert" style={s.banner("error")}>
          <strong>{t("banner.failure")}</strong>
          <div style={s.bannerNote}>
            {t("banner.failureNote", { reason: t(`reason.${state.failure}`) })}
          </div>
        </div>
      )}
      {tour.reason && (
        <div style={s.banner("warn")}>
          <strong>{t("banner.skeleton")}</strong>
          <div style={s.bannerNote}>
            {t("banner.skeletonNote", { reason: t(`reason.${tour.reason}`) })}
          </div>
        </div>
      )}
      {state.outdated && (
        <div style={s.banner("info")}>
          <strong>{t("banner.outdated")}</strong>
          <div style={s.bannerNote}>{t("banner.outdatedNote")}</div>
        </div>
      )}
      {index?.warning && (
        <div style={s.banner("warn")}>
          <strong>{t("banner.warning", { files: index.files, total: index.source_files })}</strong>
          {index.warning.map((reason) => (
            <div key={reason} style={s.bannerNote}>
              {t(`warning.${reason}`)}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
