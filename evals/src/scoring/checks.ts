/**
 * Code checks: named yes/no checks of an answer without a model. What code can decide does not go
 * to the judge.
 */

export interface CodeCheck {
  name: string;
  /** Text that must be in the answer, a pattern, or a function. */
  test: string | RegExp | ((answer: string) => boolean);
}

/** One line of a case result: a code check or a judge practice. */
export interface Row {
  practice: string;
  passed: boolean;
  evidence: string;
  by: "code" | "judge";
}

const holds = ({ test }: CodeCheck, answer: string): boolean => {
  if (typeof test === "string") return answer.includes(test);
  // A copy: a shared pattern with the flag g would remember where it stopped.
  if (test instanceof RegExp) return new RegExp(test).test(answer);
  return test(answer);
};

export const runChecks = (checks: CodeCheck[], answer: string): Row[] =>
  checks.map((c) => ({ practice: c.name, passed: holds(c, answer), evidence: "", by: "code" }));
