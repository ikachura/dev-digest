import React from "react";
import { useTranslations } from "next-intl";
import { IconBtn, SelectInput, TextInput } from "@devdigest/ui";
import { CATEGORIES, EXPECTATION_TYPES, SEVERITIES } from "../../constants";
import { parseLine } from "../../helpers";
import { s } from "../../styles";
import type { ExpectationDraft } from "../../types";
import { Field } from "../Field";

interface ExpectationRowProps {
  /** From 1. */
  number: number;
  row: ExpectationDraft;
  problems: string[];
  /** Id of the JSON problems: they name an empty line field. */
  jsonProblemsId: string;
  onChange: (row: ExpectationDraft) => void;
  onRemove: () => void;
}

export function ExpectationRow({ number, row, problems, jsonProblemsId, onChange, onRemove }: ExpectationRowProps) {
  const t = useTranslations("evalCase.expected");
  const problemId = React.useId();
  const set = (patch: Partial<ExpectationDraft>) => onChange({ ...row, ...patch });
  // The problems of a row are all about its lines.
  const lineProblem = (line: number | null) =>
    line === null ? jsonProblemsId : problems.length > 0 ? problemId : undefined;

  return (
    <div
      role="group"
      aria-label={t("row", { number })}
      aria-describedby={problems.length > 0 ? problemId : undefined}
      style={s.row}
    >
      <div style={s.rowLine}>
        <div style={s.cell(150, false)}>
          <Field label={t("type")}>
            <SelectInput
              value={row.type}
              options={EXPECTATION_TYPES.map((value) => ({ value, label: t(`types.${value}`) }))}
              onChange={(v) => set({ type: EXPECTATION_TYPES.find((type) => type === v) ?? row.type })}
            />
          </Field>
        </div>
        <div style={s.cell(240, true)}>
          <Field label={t("file")}>
            <TextInput mono value={row.file} title={row.file} onChange={(file) => set({ file })} />
          </Field>
        </div>
        <div style={s.cell(88, false)}>
          <Field label={t("firstLine")}>
            <LineInput
              value={row.start_line}
              problemId={lineProblem(row.start_line)}
              onChange={(start_line) => set({ start_line })}
            />
          </Field>
        </div>
        <div style={s.cell(88, false)}>
          <Field label={t("lastLine")}>
            <LineInput
              value={row.end_line}
              problemId={lineProblem(row.end_line)}
              onChange={(end_line) => set({ end_line })}
            />
          </Field>
        </div>
        <IconBtn icon="Trash" label={t("remove", { number })} onClick={onRemove} />
      </div>
      <div style={{ ...s.rowLine, ...s.rowLineGap }}>
        <div style={s.cell(150, false)}>
          <Field label={t("severity")}>
            <SelectInput
              mono={false}
              value={row.severity ?? ""}
              options={[{ value: "", label: t("noLabel") }, ...SEVERITIES.map((value) => ({ value, label: t(`severities.${value}`) }))]}
              onChange={(v) => set({ severity: SEVERITIES.find((severity) => severity === v) })}
            />
          </Field>
        </div>
        <div style={s.cell(150, false)}>
          <Field label={t("category")}>
            <SelectInput
              mono={false}
              value={row.category ?? ""}
              options={[{ value: "", label: t("noLabel") }, ...CATEGORIES.map((value) => ({ value, label: t(`categories.${value}`) }))]}
              onChange={(v) => set({ category: CATEGORIES.find((category) => category === v) })}
            />
          </Field>
        </div>
        <div style={s.cell(240, true)}>
          <Field label={t("title")}>
            <TextInput value={row.title ?? ""} onChange={(title) => set({ title: title || undefined })} />
          </Field>
        </div>
      </div>
      {problems.length > 0 && (
        <p id={problemId} style={s.problem}>
          {problems.join(" ")}
        </p>
      )}
    </div>
  );
}

interface LineInputProps {
  value: number | null;
  /** Id of the text that says what is wrong with the line. */
  problemId: string | undefined;
  onChange: (line: number | null) => void;
}

function LineInput({ value, problemId, onChange }: LineInputProps) {
  return (
    <input
      className="mono"
      inputMode="numeric"
      aria-invalid={problemId ? true : undefined}
      aria-describedby={problemId}
      style={s.lineInput}
      value={value ?? ""}
      onChange={(e) => onChange(parseLine(e.target.value))}
    />
  );
}
