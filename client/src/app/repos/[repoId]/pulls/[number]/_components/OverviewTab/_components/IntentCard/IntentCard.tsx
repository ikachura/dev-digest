/* IntentCard — PR Overview card with the derived intent (M3): the quoted intent,
   basis + confidence badges, In/Out of scope, risk-area chips, the scope-drift
   hint, the Sources list and a footer with Regenerate.
   States: loading skeleton · load error (Retry) · unavailable (intent:null →
   message per error code, Settings links, Generate) · stale banner · "Updating…"
   (old card dimmed) while regenerating · inline regenerate error. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, Card, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrIntentRecord, PrIntentResponse } from "@devdigest/shared";
import { useIntent, useRegenerateIntent } from "@/lib/hooks/intent";
import { SETTINGS_KEYS_HREF, SETTINGS_MODELS_HREF, TONE_COLORS } from "./constants";
import { basisLabelKey, confidenceTone, driftCount, isCapped, riskIcon, riskTone } from "./helpers";
import { IntentScope } from "./_components/IntentScope";
import { IntentSources } from "./_components/IntentSources";
import { IntentFooter } from "./_components/IntentFooter";
import { s } from "./styles";

const KNOWN_ERROR_CODES = new Set(["no_model_key", "llm_failed"]);

interface IntentCardProps {
  prId: string | null;
}

export function IntentCard({ prId }: IntentCardProps) {
  const t = useTranslations("brief.intent");
  const query = useIntent(prId);
  const regen = useRegenerateIntent(prId ?? "");
  if (!prId) return null;

  const data = query.data;
  const intent = data?.intent ?? null;
  const regenerate = () => regen.mutate();
  const updating = regen.isPending && intent != null;

  return (
    <section aria-label={t("title")} aria-busy={query.isLoading || regen.isPending}>
      <Card style={s.card}>
        <div style={s.header}>
          <SectionLabel icon="Target" right={intent ? <IntentBadges intent={intent} /> : undefined}>
            {t("title")}
          </SectionLabel>
        </div>

        {regen.error && (
          <div role="alert" style={s.banner("error")}>
            <span style={s.bannerText}>
              {t("regenerateFailed")} <span style={s.bannerDetail}>{regen.error.message}</span>
            </span>
          </div>
        )}

        {query.isLoading ? (
          <div role="status" style={s.skeletonStack}>
            <p style={s.loadingText}>{t("loading")}</p>
            <Skeleton height={18} width="80%" />
            <Skeleton height={14} width="60%" />
            <Skeleton height={14} width="45%" />
          </div>
        ) : query.isError || !data ? (
          <div role="alert" style={s.banner("error")}>
            <span style={s.bannerText}>{t("loadError")}</span>
            <Button kind="secondary" size="sm" icon="RefreshCw" onClick={() => query.refetch()}>
              {t("retry")}
            </Button>
          </div>
        ) : intent == null ? (
          <IntentUnavailable error={data.error} generating={regen.isPending} onGenerate={regenerate} />
        ) : (
          <>
            {data.state === "stale" && (
              <div role="status" style={s.banner("warn")}>
                <Icon.AlertTriangle size={14} aria-hidden style={{ color: "var(--warn)" }} />
                <span style={s.bannerText}>
                  {t("staleBanner")}
                  {data.error && <span style={s.bannerDetail}> {data.error.message}</span>}
                </span>
              </div>
            )}
            {updating && (
              <div role="status" style={s.banner("info")}>
                <span style={s.bannerText}>{t("updating")}</span>
              </div>
            )}
            <div style={s.body(updating)}>
              <IntentDetails intent={intent} />
            </div>
            <IntentFooter intent={intent} regenerating={regen.isPending} onRegenerate={regenerate} />
          </>
        )}
      </Card>
    </section>
  );
}

/** Basis badge + confidence chip; hidden for legacy rows without them. */
function IntentBadges({ intent }: { intent: PrIntentRecord }) {
  const t = useTranslations("brief.intent");
  if (!intent.basis && !intent.confidence) return null;
  const tone = intent.confidence ? TONE_COLORS[confidenceTone(intent.confidence)] : null;
  return (
    <div style={s.badges}>
      {intent.basis && (
        <span title={t(`basisHint.${intent.basis}`)}>
          <Badge
            icon={intent.basis === "stated" ? "FileText" : "Sparkles"}
            color={intent.basis === "stated" ? "var(--accent-text)" : "var(--text-secondary)"}
            bg={intent.basis === "stated" ? "var(--accent-bg)" : "var(--bg-hover)"}
          >
            {t(basisLabelKey(intent.basis))}
          </Badge>
        </span>
      )}
      {intent.confidence && tone && (
        <Badge color={tone.color} bg={tone.bg} dot>
          {t("confidenceLabel", { level: t(`confidence.${intent.confidence}`) })}
        </Badge>
      )}
    </div>
  );
}

/** The ready card body: quote, capped note, scope, risks, drift, sources. */
function IntentDetails({ intent }: { intent: PrIntentRecord }) {
  const t = useTranslations("brief.intent");
  const risks = intent.risk_areas ?? [];
  return (
    <>
      <blockquote aria-label={t("quoteAria")} style={s.quote}>
        {intent.intent}
      </blockquote>
      {isCapped(intent.sources) && (
        <p style={s.note}>
          <Icon.Info size={13} aria-hidden />
          {t("cappedNote")}
        </p>
      )}
      <IntentScope inScope={intent.in_scope} outOfScope={intent.out_of_scope} />
      {risks.length > 0 && (
        <>
          <hr style={s.divider} />
          <section aria-label={t("riskAreas")}>
            <h3 style={s.subHeading}>{t("riskAreas")}</h3>
            <ul style={s.chips}>
              {risks.map((r, i) => {
                const tone = riskTone(r.kind);
                return (
                  <li key={`${i}:${r.label}`} title={t(`risk.kind.${r.kind}`)}>
                    <Badge icon={riskIcon(r.kind)} color={tone.color} bg={tone.bg} style={s.chip(tone.border)}>
                      {r.label}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
      <DriftHint files={intent.unexplained_files ?? []} />
      <IntentSources sources={intent.sources ?? []} />
    </>
  );
}

/** "N changed files look outside the stated intent" + the file list on demand. */
function DriftHint({ files }: { files: readonly string[] }) {
  const t = useTranslations("brief.intent");
  const [open, setOpen] = React.useState(false);
  const listId = React.useId();
  const count = driftCount(files);
  if (count === 0) return null;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        style={s.disclosure("var(--warn)")}
      >
        <Icon.AlertTriangle size={14} aria-hidden />
        {t("drift", { count })}
        <span style={s.disclosureHint}>{open ? t("driftHide") : t("driftShow")}</span>
      </button>
      {open && (
        <ul id={listId} className="mono" style={s.fileList}>
          {files.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** intent:null — why (per error code), where to fix it, and Generate. */
function IntentUnavailable({
  error,
  generating,
  onGenerate,
}: {
  error: PrIntentResponse["error"];
  generating: boolean;
  onGenerate: () => void;
}) {
  const t = useTranslations("brief.intent");
  const code = error && KNOWN_ERROR_CODES.has(error.code) ? (error.code as "no_model_key" | "llm_failed") : null;
  return (
    <div style={s.skeletonStack}>
      <p style={s.unavailableTitle}>{t("unavailable.title")}</p>
      <p style={s.unavailableBody}>
        {code ? t(`unavailable.${code}`) : t("unavailable.generic")}
        {error && code !== "no_model_key" && <span style={s.bannerDetail}> {error.message}</span>}
      </p>
      <div style={s.actions}>
        <Button kind="primary" size="sm" icon="Sparkles" loading={generating} onClick={onGenerate}>
          {t("generate")}
        </Button>
        {code === "no_model_key" && (
          <Link href={SETTINGS_KEYS_HREF} style={s.link}>
            {t("openSettingsKeys")}
          </Link>
        )}
        <Link href={SETTINGS_MODELS_HREF} style={s.link}>
          {t("openSettingsModels")}
        </Link>
      </div>
    </div>
  );
}
