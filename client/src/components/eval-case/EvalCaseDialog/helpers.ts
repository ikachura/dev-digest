import type { EvalCaseDraft, EvalCaseInput, EvalCaseView, EvalErrorCode, EvalLaunchRefusal } from "@devdigest/shared";
import { EvalExpectation } from "@devdigest/shared/contracts/knowledge";
import type { EvalCaseProblem } from "@devdigest/shared/eval-rules";
import { ApiError } from "@/lib/api";
import type { CaseFailure, CaseStart, CaseValues, EvalCaseSource, ExpectationDraft, ExpectedValue } from "./types";

const ExpectationList = EvalExpectation.array();
/** Like the list that can be saved, but a line can still be empty, as in "Finding skeleton". */
const DraftList = EvalExpectation.extend({
  start_line: EvalExpectation.shape.start_line.nullable(),
  end_line: EvalExpectation.shape.end_line.nullable(),
}).array();

export type ParsedExpected =
  | { ok: true; list: EvalExpectation[] }
  | { ok: false; reason: "syntax" | "not_a_list" }
  | { ok: false; reason: "value"; at: string };

/** Reads the JSON field. `at` names the first wrong place, for example "[0].start_line". */
export function parseExpected(text: string): ParsedExpected {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "syntax" };
  }
  if (!Array.isArray(json)) return { ok: false, reason: "not_a_list" };
  const parsed = ExpectationList.safeParse(json);
  if (parsed.success) return { ok: true, list: parsed.data };
  const issue = parsed.error.issues[0]!;
  const path = issue.code === "unrecognized_keys" ? [...issue.path, ...issue.keys.slice(0, 1)] : issue.path;
  return { ok: false, reason: "value", at: path.map((p) => (typeof p === "number" ? `[${p}]` : `.${p}`)).join("") };
}

/** A change in the rows rewrites the JSON text. */
export function fromRows(rows: ExpectationDraft[]): ExpectedValue {
  return { rows, text: JSON.stringify(rows, null, 2) };
}

/** The rows that a JSON text stands for; null when it stands for none. */
export function readRows(text: string): ExpectationDraft[] | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  return DraftList.safeParse(json).data ?? null;
}

/** A JSON text with readable rows updates them; any other one leaves the last ones. */
export function fromText(current: ExpectedValue, text: string): ExpectedValue {
  return { rows: readRows(text) ?? current.rows, text };
}

/** The digits of a line field; null when it is empty. */
export function parseLine(raw: string): number | null {
  const digits = raw.replace(/\D/g, "").slice(0, 10);
  return digits === "" ? null : Number(digits);
}

type CaseContent = Pick<EvalCaseInput, "name" | "input_diff" | "input_meta" | "expected_output" | "notes">;

const toValues = (agentId: string | null, content: CaseContent): CaseValues => ({
  agentId,
  name: content.name,
  diff: content.input_diff,
  title: content.input_meta.title ?? "",
  description: content.input_meta.description ?? "",
  notes: content.notes ?? "",
  expected: fromRows(content.expected_output),
});

const EMPTY: CaseContent = {
  name: "",
  input_diff: "",
  input_meta: { title: null, description: null },
  expected_output: [],
};

export function startNew(agentId: string): CaseStart {
  const values = toValues(agentId, EMPTY);
  return { caseId: null, findingId: null, decision: null, diffMissing: false, values, baseline: values, lastResult: null };
}

export function startFromDraft(draft: EvalCaseDraft): CaseStart {
  const values = toValues(draft.agent_id, draft);
  return {
    caseId: null,
    findingId: draft.finding_id,
    decision: draft.decision,
    diffMissing: draft.diff_missing,
    values,
    baseline: values,
    lastResult: null,
  };
}

export function startFromCase(view: EvalCaseView, source: EvalCaseSource): CaseStart {
  const baseline = toValues(view.case.agent_id, view.case);
  const add = source.kind === "case" ? source.add : undefined;
  const values = add
    ? {
        ...baseline,
        expected: fromRows([
          ...baseline.expected.rows,
          { type: "must_find", file: add.file, start_line: add.start_line, end_line: add.end_line },
        ]),
      }
    : baseline;
  return {
    caseId: view.case.id,
    findingId: null,
    decision: null,
    diffMissing: false,
    values,
    baseline,
    lastResult: view.last_result,
  };
}

export function toInput(values: CaseValues, expected: EvalExpectation[]): EvalCaseInput {
  return {
    name: values.name,
    input_diff: values.diff,
    input_meta: { title: values.title || null, description: values.description || null },
    expected_output: expected,
    notes: values.notes || null,
  };
}

export const sameValues = (a: CaseValues, b: CaseValues) => JSON.stringify(a) === JSON.stringify(b);

/** The codes come from `EVAL_ERROR_CODES`, which cannot be imported as a value here
    (`eval-ci.ts` imports its neighbours as `./x.js`); the type checks the spelling. */
const hasCode = (err: ApiError, code: EvalErrorCode) => err.code === code;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function saveFailure(err: unknown): CaseFailure {
  if (err instanceof ApiError) {
    const details = (err.details ?? {}) as { problems?: EvalCaseProblem[]; case_id?: string };
    if (hasCode(err, "invalid_eval_case") && details.problems?.length) {
      return { kind: "problems", problems: details.problems };
    }
    if (hasCode(err, "finding_has_case") && details.case_id) return { kind: "has_case", caseId: details.case_id };
    if (hasCode(err, "eval_case_limit")) return { kind: "case_limit" };
  }
  return { kind: "not_saved", message: messageOf(err) };
}

export function runFailure(err: unknown): CaseFailure {
  if (err instanceof ApiError && hasCode(err, "eval_run_refused")) {
    const { reason } = (err.details ?? {}) as { reason?: EvalLaunchRefusal };
    if (reason) return { kind: "refused", reason };
  }
  return { kind: "not_started", message: messageOf(err) };
}
