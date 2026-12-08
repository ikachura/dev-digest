<!--
Create in the UI → Skills → Add skill → Create:
  Name:        over-mocking
  Type:        convention
  Description: Flag tests that mock the very unit they test, mock pure helpers, or only assert that mocks were called — such tests stay green when the real behaviour breaks.
  Body:        everything below this comment
-->
# Over-mocking

A test proves something only if the code under test actually runs. Flag tests where
mocks replace the behaviour they claim to check.

## Flag
- The module or function under test is itself mocked (`vi.mock` of the file being tested).
- Pure functions (formatting, calculation, validation) are mocked instead of called.
- The only assertions are `toHaveBeenCalled` / `toHaveBeenCalledWith` on mocks, with
  no assertion on the returned value, the persisted state, or the HTTP response.
- The mock returns exactly what the test then asserts (the test checks the mock, not the code).
- Deep mock chains (`a.b.c.d.mockReturnValue`) that encode the implementation; any
  refactor breaks them while real bugs pass.
- A database/HTTP layer mocked in a test whose purpose is the query or the request
  itself — those belong in integration tests (`*.it.test.ts` in this repo).

## Don't flag
- Mocking real boundaries: network, LLM providers, clock, randomness, file system,
  third-party SDKs — that's correct.
- Spies used in addition to real assertions on the outcome.

## Report
- Name the test, what is mocked, and which real behaviour is therefore untested.
- Suggest the fix: call the real unit, move the mock to the boundary, or assert on the outcome.
- Severity: WARNING; CRITICAL when the PR's main change is covered only by such a test.
