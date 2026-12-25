/* BriefCard — the PR Brief block on top of Overview (SPEC-03): Generate, the
   summary (as the text of the verdict banner when the newest review has a verdict),
   and what the brief was made without. Risks and Review focus have their own cards.
   States: loading → load error (only without data) → no brief → brief. On top of the
   last two: generating, failure with Retry, waiting for the intent or the files, out of date.
   Texts of the model are plain text; no link is made from them. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Card, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrBrief, PrBriefState, ReviewRecord } from "@devdigest/shared";
import { useGenerateBrief, type BriefFailure } from "@/lib/hooks/brief";
import { useIntentPending } from "@/lib/hooks/intent";
import { VerdictBanner } from "../../../VerdictBanner";
import { SETTINGS_KEYS_HREF, SHORT_SHA } from "../../constants";
import { MissingData } from "./_components/MissingData";
import { s } from "./styles";

interface BriefCardProps {
  prId: string;
  /** The last state that was read; undefined before the first one. */
  state: PrBriefState | undefined;
  isLoading: boolean;
  /** Read the saved brief again (never generates). */
  onReload: () => void;
  /** False while the changed files are being stored: a brief would be made from the old ones. */
  filesReady: boolean;
  latestReview: ReviewRecord | null;
}

export function BriefCard({ prId, state, isLoading, onReload, filesReady, latestReview }: BriefCardProps) {
  const t = useTranslations("brief.card");
  const waitingId = React.useId();
  const { generate, isGenerating, failure } = useGenerateBrief(prId);
  const intentPending = useIntentPending(prId);
  const waitsFor = intentPending ? (filesReady ? "intent" : "both") : filesReady ? null : "files";
  const waiting = waitsFor != null && !isGenerating;
  const brief = state?.brief ?? null;
  /** Shared by every button that starts a generation. */
  const start = {
    size: "sm",
    onClick: generate,
    disabled: isGenerating || waitsFor != null,
    "aria-describedby": waiting ? waitingId : undefined,
  } as const;

  return (
    <section aria-label={t("title")} aria-busy={isLoading || isGenerating} style={s.block}>
      <div style={s.header}>
        <SectionLabel
          icon="FileText"
          right={
            brief && (
              <Button {...start} kind="secondary" icon="RefreshCw" loading={isGenerating}>
                {t("regenerate")}
              </Button>
            )
          }
        >
          {t("title")}
        </SectionLabel>
      </div>

      {isLoading ? (
        <Card style={s.stack}>
          <Progress text={t("loading")} />
        </Card>
      ) : !state ? (
        <div role="alert" style={s.notice("error")}>
          <span style={s.noticeText}>{t("loadError")}</span>
          <Button kind="secondary" size="sm" icon="RefreshCw" onClick={onReload}>
            {t("retry")}
          </Button>
        </div>
      ) : (
        <>
          {failure && (
            <Failure failure={failure}>
              <Button {...start} kind="secondary" icon="RefreshCw">
                {t("retry")}
              </Button>
            </Failure>
          )}
          {brief && isGenerating && (
            <p role="status" style={s.notice("info")}>
              {t("regenerating")}
            </p>
          )}
          {waiting && (
            <p id={waitingId} role="status" style={s.muted}>
              {t(`waiting.${waitsFor}`)}
            </p>
          )}
          {brief ? (
            <SavedBrief brief={brief} outdated={state.outdated} latestReview={latestReview} />
          ) : (
            <Card style={s.stack}>
              {isGenerating ? <Progress text={t("generating")} /> : <p style={s.text}>{t("none")}</p>}
              <Button {...start} kind="primary" icon="Sparkles" loading={isGenerating} style={s.start}>
                {t("generate")}
              </Button>
            </Card>
          )}
        </>
      )}
    </section>
  );
}

function Progress({ text }: { text: string }) {
  return (
    <div role="status" style={s.stack}>
      <p style={s.muted}>{text}</p>
      <Skeleton height={18} width="70%" />
      <Skeleton height={14} width="90%" />
      <Skeleton height={14} width="55%" />
    </div>
  );
}

/** Why the last generation gave no brief; `children` is the Retry button. */
function Failure({ failure, children }: { failure: BriefFailure; children: React.ReactNode }) {
  const t = useTranslations("brief");
  return (
    <div role="alert" style={s.notice("error")}>
      <p style={s.noticeText}>
        <strong>{t("card.failed")}</strong> <span>{t(`failure.${failure}`)}</span>
      </p>
      {failure === "no_api_key" && (
        <Link href={SETTINGS_KEYS_HREF} style={s.link}>
          {t("card.addKey")}
        </Link>
      )}
      {children}
    </div>
  );
}

function SavedBrief({
  brief,
  outdated,
  latestReview,
}: {
  brief: PrBrief;
  outdated: boolean;
  latestReview: ReviewRecord | null;
}) {
  const t = useTranslations("brief.card");
  return (
    <>
      {outdated && (
        <div role="status" style={s.notice("warn")}>
          <Icon.AlertTriangle size={14} aria-hidden style={s.warnIcon} />
          <span style={s.noticeText}>{t("outdated", { sha: brief.commit.slice(0, SHORT_SHA) })}</span>
        </div>
      )}
      {/* The numbers are those of ReviewRunAccordion on the Agent runs tab. */}
      {latestReview?.verdict ? (
        <VerdictBanner
          namespace="brief.banner"
          verdict={latestReview.verdict}
          summary={brief.summary}
          score={latestReview.score}
          findingsCount={latestReview.findings.length}
          agentName={latestReview.agent_name}
        />
      ) : (
        <Card>
          <p style={s.text}>{brief.summary}</p>
        </Card>
      )}
      <MissingData missing={brief.missing} />
    </>
  );
}
