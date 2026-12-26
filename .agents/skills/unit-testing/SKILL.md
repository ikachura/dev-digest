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
2. **Clean up after each test.** `afterEach` undoes everything the tests changed, each thing with its own call. A file
   with `vi.useFakeTimers()` has `vi.useRealTimers()` in `afterEach`. A file with `vi.stubGlobal()` has
   `vi.unstubAllGlobals()` there. A file with `vi.spyOn()` has `vi.restoreAllMocks()` there. Otherwise the next test
   depends on the order of the run.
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
7. **An LLM answer is checked by its structure.** The expected value of a field with text of the model is always
   `expect.any(String)`, in every test: `expect(result).toMatchObject({ title: expect.any(String), files: 1 })`. This
   also holds when a fake returned the text: to compare it with the text of the fake proves nothing about our code.
   What our code computes, such as the count here, is compared exactly.

## Result

One complete test file: a `describe` per unit, one behaviour per `it`, the edge that matters next to the
happy path (boundary value, empty input, error).
