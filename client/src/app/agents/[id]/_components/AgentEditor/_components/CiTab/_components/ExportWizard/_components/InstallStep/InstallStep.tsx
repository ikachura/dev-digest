/* InstallStep — a pull request or a zip, and what to do when the export was refused. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { CiExportInputBody, CiExportPreview } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { GUIDE_URL } from "../../constants";
import { s } from "../../styles";

type Action = CiExportInputBody["action"];

export function InstallStep({
  repo,
  preview,
  action,
  onAction,
  pending,
  error,
  onRetry,
  onNewPreview,
  onEditWorkflow,
}: {
  repo: string;
  preview: CiExportPreview;
  action: Action;
  onAction: (action: Action) => void;
  pending: boolean;
  error: Error | null;
  onRetry: () => void;
  onNewPreview: () => void;
  onEditWorkflow: () => void;
}) {
  const t = useTranslations("ciExport");
  const count = preview.files.length + (preview.runner ? 1 : 0);
  const code = error instanceof ApiError ? error.code : undefined;
  const runnerMissing = preview.runner === null || code === "ci_runner_not_built";

  return (
    <div style={s.column}>
      <div role="group" aria-label={t("installStep.how")} style={s.column}>
        <button
          type="button"
          aria-pressed={action === "open_pr"}
          disabled={pending}
          onClick={() => onAction("open_pr")}
          style={s.card(action === "open_pr")}
        >
          <span style={s.cardHead}>
            <Icon.GitPullRequest size={17} />
            <span style={s.cardTitle}>{t("installStep.pr")}</span>
            <span style={s.cardSide}>
              <Badge color="var(--accent-text)" bg="var(--accent-bg)">
                {t("recommended")}
              </Badge>
            </span>
          </span>
          <span style={{ ...s.cardText, display: "block" }}>
            {t.rich("installStep.prDesc", { count, repo: () => <span className="mono">{repo}</span> })}
          </span>
        </button>
        <button
          type="button"
          aria-pressed={action === "files"}
          disabled={pending}
          onClick={() => onAction("files")}
          style={s.card(action === "files")}
        >
          <span style={s.cardHead}>
            <Icon.Copy size={17} />
            <span style={s.cardTitle}>{t("installStep.zip")}</span>
            <span style={s.cardSide}>{t("installStep.zipDesc")}</span>
          </span>
        </button>
      </div>

      {error && (
        <div role="alert" style={s.error}>
          <strong>{t("installStep.failed")}</strong>{" "}
          {code === "ci_preview_outdated" ? t("installStep.outdated") : error.message}
          {code === "github_rights" && <p style={{ ...s.text, marginTop: 8 }}>{t("installStep.rights")}</p>}
          <div style={s.actions}>
            {code === "ci_preview_outdated" ? (
              <Button size="sm" onClick={onNewPreview}>
                {t("installStep.openPreview")}
              </Button>
            ) : code === "ci_workflow_invalid" ? (
              <Button size="sm" icon="Edit" onClick={onEditWorkflow}>
                {t("installStep.openWorkflow")}
              </Button>
            ) : (
              <Button size="sm" icon="RefreshCw" onClick={onRetry}>
                {t("retry")}
              </Button>
            )}
          </div>
        </div>
      )}

      {runnerMissing && (
        <div role="note" style={s.warning}>
          {t("installStep.runnerMissing")}
          <code className="mono" style={s.command}>
            {preview.build_command}
          </code>
          <div style={s.actions}>
            {/* Another build changes the exported files, so they must be looked at again. */}
            <Button size="sm" icon="RefreshCw" onClick={onNewPreview}>
              {t("installStep.checkAgain")}
            </Button>
          </div>
        </div>
      )}

      <p style={{ ...s.hint, textAlign: "center" }}>
        {t.rich("installStep.help", {
          link: (text) => (
            <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer" style={s.link}>
              {text}
            </a>
          ),
        })}
      </p>
    </div>
  );
}
