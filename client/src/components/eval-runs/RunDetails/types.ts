/** Opens the form of a current case with a new `must_find` row for this place. */
export type AddExpectation = (
  caseId: string,
  place: { file: string; start_line: number; end_line: number },
) => void;
