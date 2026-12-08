/* ConventionCard — one extracted convention: the rule (editable inline), its
   evidence (file:lines linking to GitHub + the snippet, copyable), the model's
   confidence, and Accept / Reject (clicking the active one returns it to pending)
   / Edit (makes the rule an inline text field). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, IconBtn, ProgressBar } from "@devdigest/ui";
import type { ConventionCandidate, ConventionStatus } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { useToast } from "@/lib/toast";
import { confidenceColor, evidenceLabel, nextStatus, statusOf } from "./helpers";
import { s } from "./styles";

export function ConventionCard({
  convention: c,
  repoFullName,
  branch,
  busy,
  onStatus,
  onRule,
}: {
  convention: ConventionCandidate;
  repoFullName?: string;
  branch?: string;
  busy?: boolean;
  onStatus: (status: ConventionStatus) => void;
  /** Resolves when saved; the editor closes on success. */
  onRule: (rule: string) => Promise<unknown>;
}) {
  const t = useTranslations("conventions.card");
  const toast = useToast();
  const status = statusOf(c);
  const [draft, setDraft] = React.useState<string | null>(null);
  const label = evidenceLabel(c);
  const href =
    repoFullName && branch
      ? githubBlobUrl(repoFullName, branch, c.evidence_path, c.evidence_start_line ?? undefined, c.evidence_end_line ?? undefined)
      : undefined;
  const pct = Math.round(c.confidence * 100);

  const saveRule = async () => {
    const next = draft?.trim();
    if (!next || next === c.rule) return setDraft(null);
    try {
      await onRule(next);
      setDraft(null);
    } catch {
      // The mutation's global toast says what failed; keep the edit so it can be retried.
    }
  };

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(c.evidence_snippet);
      toast.success(t("copied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  return (
    <article style={s.card(status)} aria-label={c.rule} data-status={status}>
      <div style={s.main}>
        {draft === null ? (
          <h3 style={s.rule}>{c.rule}</h3>
        ) : (
          <div style={s.editBox}>
            <textarea
              aria-label={t("ruleLabel")}
              value={draft}
              rows={2}
              maxLength={500}
              onChange={(e) => setDraft(e.target.value)}
              style={s.textarea}
              autoFocus
            />
            <div style={s.editActions}>
              <Button kind="primary" size="sm" onClick={saveRule} disabled={!draft.trim() || busy}>
                {t("save")}
              </Button>
              <Button kind="secondary" size="sm" onClick={() => setDraft(null)}>
                {t("cancel")}
              </Button>
            </div>
          </div>
        )}

        <div style={s.evidence}>
          <div style={s.evidenceHead}>
            {href ? (
              <a
                className="mono"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                style={s.evidenceLink}
                aria-label={t("openOnGithub", { file: label })}
              >
                {label}
              </a>
            ) : (
              <span className="mono" style={s.evidenceLink}>
                {label}
              </span>
            )}
            <IconBtn icon="Copy" label={t("copy")} onClick={copy} />
          </div>
          <pre className="mono" style={s.snippet}>
            {c.evidence_snippet}
          </pre>
        </div>

        <div style={s.confidenceRow}>
          <span>{t("confidence")}</span>
          <div style={s.confidenceBar}>
            <ProgressBar value={pct} color={confidenceColor(c.confidence)} />
          </div>
          <span className="mono" style={s.confidenceNum}>
            {pct}%
          </span>
        </div>
      </div>

      <div style={s.actions}>
        <Button
          kind={status === "accepted" ? "primary" : "secondary"}
          icon="Check"
          aria-pressed={status === "accepted"}
          disabled={busy}
          onClick={() => onStatus(nextStatus(status, "accepted"))}
        >
          {status === "accepted" ? t("accepted") : t("accept")}
        </Button>
        <Button
          kind={status === "rejected" ? "danger" : "secondary"}
          icon="X"
          aria-pressed={status === "rejected"}
          disabled={busy}
          onClick={() => onStatus(nextStatus(status, "rejected"))}
        >
          {status === "rejected" ? t("rejected") : t("reject")}
        </Button>
        <Button kind="secondary" icon="Edit" disabled={busy || draft !== null} onClick={() => setDraft(c.rule)}>
          {t("edit")}
        </Button>
      </div>
    </article>
  );
}
