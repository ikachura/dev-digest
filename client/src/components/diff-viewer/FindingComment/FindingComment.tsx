/* FindingComment — a review finding rendered inline under its diff line (or in
   the not-in-patch block): severity rail, header, line + confidence, rationale,
   suggested fix and Accept/Dismiss. The header collapses it to one line.
   Compact sibling of the app-level FindingCard (components/ may not import app/). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  Button,
  CategoryTag,
  ConfidenceNum,
  Icon,
  Markdown,
  SeverityBadge,
  type Category,
} from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { SEVERITY_COLOR } from "../constants";
import { findingLineRange } from "../findings";
import { s } from "./styles";

export function FindingComment({
  finding,
  pending,
  onAction,
}: {
  finding: FindingRecord;
  pending?: boolean;
  onAction?: (action: "accept" | "dismiss") => void;
}) {
  const t = useTranslations("prReview");
  const [expanded, setExpanded] = React.useState(true);
  const accepted = !!finding.accepted_at;
  const dismissed = !!finding.dismissed_at;
  const range = findingLineRange(finding);
  const lineText =
    range.end === null
      ? t("smartDiff.line", { line: range.start })
      : t("smartDiff.lineRange", { start: range.start, end: range.end });

  return (
    <div data-finding-id={finding.id} style={s.card(SEVERITY_COLOR[finding.severity], accepted || dismissed)}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={t(expanded ? "smartDiff.collapseFinding" : "smartDiff.expandFinding")}
        onClick={() => setExpanded((e) => !e)}
        style={s.header}
      >
        <SeverityBadge severity={finding.severity} />
        <span style={s.title}>{finding.title}</span>
        <CategoryTag category={finding.category as Category} />
        {accepted && <span style={s.acceptedTag}>{t("finding.accepted")}</span>}
        <Icon.ChevronDown size={14} style={s.chevron(expanded)} />
      </button>

      {expanded && (
        <div style={s.body}>
          <div style={s.metaRow}>
            <span className="mono tnum">{lineText}</span>
            <span aria-hidden>·</span>
            <ConfidenceNum value={finding.confidence} />
          </div>
          <div style={s.prose}>
            <Markdown>{finding.rationale}</Markdown>
          </div>
          {finding.suggestion && (
            <div style={s.fixBox}>
              <div style={s.fixLabel}>{t("finding.suggestedFix")}</div>
              <div style={s.prose}>
                <Markdown>{finding.suggestion}</Markdown>
              </div>
            </div>
          )}
          <div style={s.actions}>
            <Button
              kind="secondary"
              size="sm"
              icon="Check"
              disabled={pending}
              active={accepted}
              onClick={() => onAction?.("accept")}
            >
              {t("finding.accept")}
            </Button>
            <Button
              kind="ghost"
              size="sm"
              icon="X"
              disabled={pending}
              active={dismissed}
              onClick={() => onAction?.("dismiss")}
            >
              {t("finding.dismiss")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
