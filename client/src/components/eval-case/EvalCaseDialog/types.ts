import type { EvalCaseDraft, EvalCaseView, EvalExpectation, EvalLaunchRefusal } from "@devdigest/shared";
import type { EvalCaseProblem } from "@devdigest/shared/eval-rules";

/** Where the form gets its content from. */
export type EvalCaseSource =
  | { kind: "new"; agentId: string }
  | { kind: "finding"; findingId: string }
  | { kind: "case"; caseId: string; add?: { file: string; start_line: number; end_line: number } };

/** An expectation in the form; null = an empty line field, which makes the JSON invalid. */
export type ExpectationDraft = Omit<EvalExpectation, "start_line" | "end_line"> & {
  start_line: number | null;
  end_line: number | null;
};

/** `rows` holds the last list that could be read; `text` is what the JSON field shows. */
export interface ExpectedValue {
  rows: ExpectationDraft[];
  text: string;
}

export interface CaseValues {
  agentId: string | null;
  name: string;
  diff: string;
  title: string;
  description: string;
  notes: string;
  expected: ExpectedValue;
}

/** The loaded content of the form. */
export interface CaseStart {
  caseId: string | null;
  findingId: string | null;
  decision: EvalCaseDraft["decision"] | null;
  diffMissing: boolean;
  /** What the form shows at first. */
  values: CaseValues;
  /** What counts as unchanged. */
  baseline: CaseValues;
  lastResult: EvalCaseView["last_result"];
}

/** Why the last Save or Run case did not work. */
export type CaseFailure =
  | { kind: "problems"; problems: EvalCaseProblem[] }
  | { kind: "case_limit" }
  | { kind: "has_case"; caseId: string }
  /** The case itself was saved. */
  | { kind: "refused"; reason: EvalLaunchRefusal }
  | { kind: "not_started"; message: string }
  | { kind: "not_saved"; message: string };
