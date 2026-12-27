/* ExpectedOutput — the expectations as rows and as JSON of the same data (AC-12, AC-13).
   The JSON text and the last valid list live in the form; both views only change them. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Textarea } from "@devdigest/ui";
import { SKELETON } from "../../constants";
import { fromRows, fromText, readRows, type ParsedExpected } from "../../helpers";
import { s } from "../../styles";
import type { ExpectedValue } from "../../types";
import { ExpectationRow } from "./ExpectationRow";

interface ExpectedOutputProps {
  value: ExpectedValue;
  parsed: ParsedExpected;
  /** Problems of the whole list. */
  problems: string[];
  /** Problems by the index of the row. */
  rowProblems: Map<number, string[]>;
  onChange: (value: ExpectedValue) => void;
}

export function ExpectedOutput({ value, parsed, problems, rowProblems, onChange }: ExpectedOutputProps) {
  const t = useTranslations("evalCase.expected");
  const sectionRef = React.useRef<HTMLElement>(null);
  const { rows } = value;
  const lockedId = React.useId();
  const problemsId = React.useId();
  // The rows are then older than the text, and a change of a row would overwrite it.
  const locked = !parsed.ok && readRows(value.text) === null;
  const isInvalid = !parsed.ok || problems.length > 0;
  const isEmpty = parsed.ok && parsed.list.length === 0;

  const remove = (index: number) => {
    onChange(fromRows(rows.filter((_, i) => i !== index)));
    // The clicked button goes away with its row.
    sectionRef.current?.querySelector("button")?.focus();
  };

  return (
    <section ref={sectionRef} aria-label={t("label")}>
      <div style={s.sectionHead}>
        <h3 style={s.sectionTitle}>{t("label")}</h3>
        {isEmpty && <Badge mono>{t("empty")}</Badge>}
        <span role="status">
          {parsed.ok ? (
            <Badge icon="Check" color="var(--ok)">
              {t("validJson")}
            </Badge>
          ) : (
            <Badge icon="X" color="var(--crit)">
              {t("invalidJson")}
            </Badge>
          )}
        </span>
        <div style={s.push}>
          <Button
            kind="ghost"
            size="sm"
            icon="Plus"
            disabled={locked}
            aria-describedby={locked ? lockedId : undefined}
            onClick={() => onChange(fromRows([...rows, SKELETON]))}
          >
            {t("skeleton")}
          </Button>
        </div>
      </div>

      {locked && (
        <p id={lockedId} style={s.locked}>
          {t("locked")}
        </p>
      )}
      {rows.length > 0 && (
        <fieldset disabled={locked} aria-describedby={locked ? lockedId : undefined} style={s.rows(locked)}>
          {rows.map((row, index) => (
            <ExpectationRow
              // A row has no id and no state of its own, so its place is a safe key.
              key={index}
              number={index + 1}
              row={row}
              problems={rowProblems.get(index) ?? []}
              jsonProblemsId={problemsId}
              onChange={(next) => onChange(fromRows(rows.map((r, i) => (i === index ? next : r))))}
              onRemove={() => remove(index)}
            />
          ))}
        </fieldset>
      )}
      <Textarea
        mono
        rows={8}
        aria-label={t("json")}
        aria-invalid={isInvalid || undefined}
        aria-describedby={isInvalid ? problemsId : undefined}
        value={value.text}
        onChange={(text) => onChange(fromText(value, text))}
      />
      {isEmpty && <p style={s.hint}>{t("emptyMeaning")}</p>}
      <div id={problemsId}>
        {!parsed.ok && (
          <p style={s.problem}>
            {parsed.reason === "value" ? t("invalid.value", { at: parsed.at }) : t(`invalid.${parsed.reason}`)}
          </p>
        )}
        {problems.map((text) => (
          <p key={text} style={s.problem}>
            {text}
          </p>
        ))}
      </div>
    </section>
  );
}
