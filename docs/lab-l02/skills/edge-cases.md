<!--
Create in the UI → Skills → Add skill → Create:
  Name:        edge-cases
  Type:        rubric
  Description: For each changed function, flag missing tests for boundary and corner inputs — empty, zero, negative, max, null/undefined, duplicates, unicode, time zones — that its parameters can realistically receive.
  Body:        everything below this comment
-->
# Missing edge cases

Tests that only use one "typical" input miss most real bugs. For each changed function,
derive the corner inputs from its parameter types and check that the tests cover them.

## Checklist by input type
- **Numbers:** 0, negative, 1, the exact limit and limit ± 1, very large, `NaN`, decimals/rounding.
- **Strings:** empty `""`, whitespace only, very long, unicode/emoji, different case.
- **Arrays / collections:** empty, one element, duplicates, unsorted, very large.
- **Optional values:** `null`, `undefined`, missing object keys.
- **Dates / time:** month and year boundaries, leap day, DST change, time zones, past vs future.
- **Money:** zero amount, smallest unit, currency rounding.
- **Concurrency / order:** the same call twice, out-of-order responses, retry after partial success.

## Rules
- Only report inputs the function can realistically receive from its callers in the diff.
- Boundary of a limit in the code (`<` vs `<=`) without a test at the exact limit → always report.

## Report
- Name the function, the missing input, and what the code would do with it.
- Suggest the exact test case (input → expected output).
- Severity: WARNING by default; CRITICAL when the corner input leads to wrong money,
  lost data or a crash on a request path.
