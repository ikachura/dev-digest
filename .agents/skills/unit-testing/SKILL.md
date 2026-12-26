---
name: unit-testing
description: Rules for unit tests in this repository (vitest). Use when writing, extending or reviewing a plain `*.test.ts` file for a function, a service or a helper, also when the user only says "add tests" or "cover this with tests". Not for integration tests (`*.it.test.ts`), React components or e2e flows.
---

# Unit testing

For plain `*.test.ts` files. A unit test here runs in milliseconds, gives the same result on every
machine and on every day, and needs no Docker, network, key or model.

## Rules

1. **Fixed clock.** If the code reads the time, call `vi.useFakeTimers()` and
   `vi.setSystemTime(new Date('2026-01-15T12:00:00Z'))` (any fixed date) before each test, and count all other
   dates from it. A test that uses the real time passes today and fails next week.
2. **Clean up after each test.** What a test changes, `afterEach` puts back: `vi.useRealTimers()` after fake
   timers, `vi.restoreAllMocks()` after spies, `vi.unstubAllGlobals()` after stubbed globals. Otherwise the
   next test depends on the order of the run.
3. **Mock only at I/O boundaries.** Database, network, file system, clock, model. The function under test and
   the pure helpers it calls stay real: a test of a mock proves nothing.
4. **The LLM only through a fake provider.** Pass an object that implements the provider interface as the
   argument the code already takes. Do not mock the module of an SDK.
5. **No snapshots of dynamic output.** `toMatchSnapshot()` and `toMatchInlineSnapshot()` on text of a model, dates
   or ids break on every run or get updated without reading.
6. **A comment directly above every `expect`.** The line directly above each `expect(...)` is a `//` comment
   with the behaviour it proves, for example `// a review of exactly 7 days is already stale`. This holds for every
   `expect`, also when several stand together: each has its own line. The reader sees what is promised without
   decoding the assertion.
7. **An LLM answer is checked by its structure.** A field that holds text of the model is checked by type,
   `toMatchObject({ title: expect.any(String) })`, in every test of the file. Never `toBe`, `toEqual` or `toContain`
   with a concrete text on it, not even with the text the fake returns: such a test only repeats the fake. If our
   code changes that text, check the form: trimming is `expect(result.title).toMatch(/^\S(.*\S)?$/)`. Fields that
   our code computes (counts, ids, dates) are compared exactly.

## Result

One complete test file: a `describe` per unit, one behaviour per `it`, the edge that matters next to the
happy path (boundary value, empty input, error).
