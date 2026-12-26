/* TargetStep — GitHub Actions and the repository that gets the reviewer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon, SelectInput } from "@devdigest/ui";
import type { Provider } from "@devdigest/shared";
import { useRepos } from "@/lib/hooks/core";
import { s } from "../../styles";

export function TargetStep({
  repos,
  repo,
  onRepo,
  unsupportedProvider,
  replaces,
}: {
  repos: ReturnType<typeof useRepos>;
  repo: string | null;
  onRepo: (repo: string | null) => void;
  /** The agent's provider when CI cannot run it. */
  unsupportedProvider: Provider | null;
  /** Another agent that this export would replace in the repository. */
  replaces: string | null;
}) {
  const t = useTranslations("ciExport");
  return (
    <div style={s.column}>
      {/* The only target, so there is nothing to click. */}
      <div role="group" aria-label={t("target.gha")} style={s.card(true)}>
        <div style={s.cardHead}>
          <Icon.Workflow size={18} style={{ color: "var(--accent-text)" }} />
          <span style={s.cardTitle}>{t("target.gha")}</span>
          <span style={s.cardSide}>
            <Badge color="var(--accent-text)" bg="var(--accent-bg)">
              {t("recommended")}
            </Badge>
          </span>
        </div>
        <p style={s.cardText}>{t("target.ghaDesc")}</p>
      </div>

      {repos.data ? (
        <div>
          <label>
            <span style={s.label}>{t("target.repo")}</span>
            <SelectInput
              value={repo ?? ""}
              onChange={(value) => onRepo(value || null)}
              options={[
                { value: "", label: t("target.choose") },
                ...repos.data.map((r) => r.full_name),
              ]}
            />
          </label>
          <p style={{ ...s.hint, marginTop: 8 }}>{t(repos.data.length === 0 ? "target.noRepos" : "target.repoHint")}</p>
        </div>
      ) : repos.isError ? (
        <div role="alert" style={s.error}>
          {t("target.reposError", { message: repos.error.message })}
          <div style={s.actions}>
            <Button size="sm" icon="RefreshCw" onClick={() => void repos.refetch()}>
              {t("retry")}
            </Button>
          </div>
        </div>
      ) : (
        <p role="status" style={s.text}>
          {t("target.loadingRepos")}
        </p>
      )}

      {unsupportedProvider && (
        <div role="alert" style={s.warning}>
          {t("target.unsupportedProvider", { provider: unsupportedProvider })}
        </div>
      )}
      {replaces && (
        <div role="status" style={s.warning}>
          {t("target.replaces", { agent: replaces })}
        </div>
      )}
    </div>
  );
}
