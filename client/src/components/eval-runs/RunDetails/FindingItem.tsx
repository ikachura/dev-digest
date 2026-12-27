"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Markdown } from "@devdigest/ui";
import type { EvalTrialResult, Finding } from "@devdigest/shared";
import { formatPlace } from "@/lib/format";
import type { AddExpectation } from "./types";
import { Fold } from "./Fold";
import { MATCH_COLOR, s } from "./styles";

interface FindingItemProps {
  finding: Finding;
  /** Of a kept finding. */
  match?: EvalTrialResult["findings"][number]["match"];
  /** Why a dropped citation was dropped. */
  reason?: string;
  onAdd?: (place: Parameters<AddExpectation>[1]) => void;
}

/** A finding of the model. All its text is untrusted: plain, or through Markdown. */
export function FindingItem({ finding, match, reason, onAdd }: FindingItemProps) {
  const t = useTranslations("evalRuns.details");
  const { file, start_line, end_line, title } = finding;
  return (
    <li style={s.finding}>
      <div style={s.findingHead}>
        {match && <strong style={{ color: MATCH_COLOR[match] }}>{t(`match.${match}`)}</strong>}
        <span style={s.findingTitle}>{title}</span>
        <span className="mono" style={s.place}>
          {formatPlace(finding)}
        </span>
        {onAdd && (
          <Button
            size="sm"
            icon="Plus"
            aria-label={t("addFinding", { title })}
            // The model may give the lines in the wrong order; scoring reads them as the same range.
            onClick={() =>
              onAdd({ file, start_line: Math.min(start_line, end_line), end_line: Math.max(start_line, end_line) })
            }
          >
            {t("add")}
          </Button>
        )}
      </div>
      {reason && <p style={s.text}>{reason}</p>}
      {finding.rationale && (
        <Fold title={t("rationale")}>
          <Markdown relativeLinks="text">{finding.rationale}</Markdown>
        </Fold>
      )}
    </li>
  );
}
