import { useTranslations } from "next-intl";
import { EVAL_LIMITS, type EvalCaseProblem } from "@devdigest/shared/eval-rules";

export interface ProblemTexts {
  name: string[];
  diff: string[];
  expected: string[];
  /** By the index of the expectation. */
  rows: Map<number, string[]>;
  /** Problems of no single field. */
  form: string[];
}

/** The reasons of AC-14 as text, sorted by the field they belong to. */
export function useProblemTexts(problems: EvalCaseProblem[]): ProblemTexts {
  const t = useTranslations("evalCase.problems");
  const texts: ProblemTexts = { name: [], diff: [], expected: [], rows: new Map(), form: [] };
  for (const problem of problems) {
    switch (problem.code) {
      case "name_empty":
        texts.name.push(t(problem.code));
        break;
      case "diff_too_large":
        texts.diff.push(t(problem.code, { kb: EVAL_LIMITS.diff_bytes / 1024 }));
        break;
      case "diff_unreadable":
      case "diff_without_hunks":
        texts.diff.push(t(problem.code));
        break;
      case "too_many_expectations":
        texts.expected.push(t(problem.code, { limit: EVAL_LIMITS.expectations }));
        break;
      case "forbidden_characters":
        texts.form.push(t(problem.code));
        break;
      default:
        texts.rows.set(problem.index, [...(texts.rows.get(problem.index) ?? []), t(problem.code)]);
    }
  }
  return texts;
}
