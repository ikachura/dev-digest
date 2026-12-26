/* ConfigureStep — triggers, secrets, way of posting, and how to block merges. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { CiPostAs, CiSecretStatus, CiTrigger } from "@devdigest/shared";
import { useCiSecret } from "@/lib/hooks/ci-export";
import { POST_AS, SECRET_NAME, TRIGGERS } from "../../constants";
import { s } from "../../styles";

const STATUS_COLORS = {
  ready: { color: "var(--ok)", bg: "var(--ok-bg)" },
  not_set: { color: "var(--warn)", bg: "var(--warn-bg)" },
  cant_check: {},
  checking: {},
} as const;

type SecretState = CiSecretStatus["status"] | "checking";

export function ConfigureStep({
  agentId,
  repo,
  triggers,
  onTriggers,
  postAs,
  onPostAs,
  locked,
  onReset,
}: {
  agentId: string;
  repo: string;
  triggers: CiTrigger[];
  onTriggers: (triggers: CiTrigger[]) => void;
  postAs: CiPostAs;
  onPostAs: (postAs: CiPostAs) => void;
  /** The workflow has manual edits, which these controls would not change. */
  locked: boolean;
  onReset: () => void;
}) {
  const t = useTranslations("ciExport.configure");
  const tWizard = useTranslations("ciExport");
  const secret = useCiSecret(agentId, repo);
  const keyStatus: SecretState = secret.isError ? "cant_check" : (secret.data?.status ?? "checking");
  const secrets: { name: string; text: string; status: SecretState }[] = [
    { name: SECRET_NAME, text: t("openrouterKey"), status: keyStatus },
    { name: "GITHUB_TOKEN", text: t("githubToken"), status: "ready" },
  ];
  const toggle = (trigger: CiTrigger) =>
    onTriggers(TRIGGERS.filter((x) => (x === trigger ? !triggers.includes(x) : triggers.includes(x))));

  return (
    <div style={s.column}>
      {locked && (
        <div role="note" style={s.warning}>
          {t("locked")}
          <div style={s.actions}>
            <Button size="sm" icon="RefreshCw" onClick={onReset}>
              {t("reset")}
            </Button>
          </div>
        </div>
      )}

      <fieldset disabled={locked} style={s.fieldset}>
        <legend style={s.label}>{t("trigger")}</legend>
        <div style={s.chips}>
          {TRIGGERS.map((trigger) => {
            const on = triggers.includes(trigger);
            return (
              <button
                key={trigger}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(trigger)}
                style={s.chip(on, locked)}
              >
                {on && <Icon.Check size={13} />}
                {`pull_request:${trigger}`}
              </button>
            );
          })}
        </div>
        <p style={{ ...s.hint, marginTop: 8 }}>{tWizard("alwaysOnEdit")}</p>
        {triggers.length === 0 && (
          <p role="status" style={{ ...s.hint, marginTop: 8 }}>
            {t("noTrigger")}
          </p>
        )}
      </fieldset>

      <div>
        <div style={s.label}>{t("secrets")}</div>
        <ul aria-label={t("secrets")} style={{ ...s.list, ...s.secrets }}>
          {secrets.map(({ name, text, status }, i) => (
            <li key={name} style={s.secret(i === 0)}>
              <span className="mono" style={s.secretName}>
                {name}
              </span>
              <span style={s.secretText}>{text}</span>
              <Badge dot {...STATUS_COLORS[status]}>
                {t(`status.${status}`)}
              </Badge>
            </li>
          ))}
        </ul>
        <p style={s.hint}>{t("secretsHint")}</p>
      </div>

      <fieldset disabled={locked} style={s.fieldset}>
        <legend style={s.label}>{t("postAs")}</legend>
        {POST_AS.map((option) => (
          <div key={option} style={s.cardHead}>
            <label style={s.radio(locked)}>
              <input
                type="radio"
                name="ci-post-as"
                checked={postAs === option}
                onChange={() => onPostAs(option)}
                style={s.radioInput}
              />
              {t(`postAsOption.${option}`)}
            </label>
            {option === "github_review" && <Recommended />}
          </div>
        ))}
      </fieldset>

      <div style={{ ...s.box, display: "flex", gap: 10 }}>
        <Icon.Info size={15} style={s.fileIcon} />
        <span>{t.rich("blockMerge", { b: (text) => <b style={s.strong}>{text}</b> })}</span>
      </div>
    </div>
  );
}

function Recommended() {
  const t = useTranslations("ciExport");
  return (
    <Badge color="var(--accent-text)" bg="var(--accent-bg)">
      {t("recommended")}
    </Badge>
  );
}
