---
name: flaky-tests
description: Flag tests whose result can change between runs — real time, randomness, unawaited promises, shared state, order dependence, real network or ports — and name the source of nondeterminism.
type: convention
---
# Flaky tests

A test that sometimes fails trains the team to ignore red builds. Flag any test in the
diff whose outcome depends on something the test does not control.

## Sources of nondeterminism
- **Time:** `Date.now()`, `new Date()`, timers or `setTimeout` without fake timers;
  assertions on "today", durations or time zones.
- **Randomness:** `Math.random()`, random ids/UUIDs in asserted output, unseeded faker data.
- **Async:** a promise not awaited, `forEach(async …)`, assertions before the async work
  finishes, missing `await` on `expect(...).rejects`.
- **Sleeps:** fixed `sleep(100)` waits instead of waiting for a condition.
- **Shared state:** module-level variables, singletons, a DB or file reused between
  tests without cleanup; tests that pass only in a certain order.
- **Environment:** real network calls, fixed ports, current working directory, locale,
  machine time zone, environment variables not reset.
- **Ordering:** asserting the order of results from an unordered query, `Object.keys`
  order of mixed keys, parallel promises compared by order.

## Report
- Name the test, the exact line, and the source of nondeterminism.
- Suggest the fix: fake timers, injected clock, seeded random, await the condition,
  isolate state (fresh fixture per test), sort before asserting.
- Severity: WARNING; CRITICAL if the test guards a release gate (CI-blocking suite) and
  the flake is likely (timing under load, real network).
