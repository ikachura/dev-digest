# Skills catalog — plan for review

Goal: recreate the six skills from the screenshots (Skills Lab → Skills) as real, useful
skills in the dev workspace, link them to the existing reviewers like the Agents
screenshot shows, and keep each one as an importable `.md` file in the repo, so a fresh
database can get them back in a minute.

Nothing is created yet. This file is for review. Every **[?]** is a decision for you;
my proposal comes first.

---

## 1. What we can and can't reproduce from the screenshots

| Screenshot element | Plan |
|---|---|
| 6 skills: name, type, description, body | ✅ Full content below (descriptions written as directives; the 1-line versions in the screenshots are truncated, so I completed them) |
| Enabled toggle (`phantom-api-gate` is off) | ✅ `phantom-api-gate` created with `enabled: false` |
| Source labels Manual / Extracted / Community / Imported | ⚠️ The API only accepts `manual` and `imported_url`. **[?]** See §4 |
| Links: Security Reviewer has 3 of 6 enabled, in order | ✅ Same order (see §3) |
| "3 agents" on `pr-quality-rubric` | ✅ Linked to Security + General + Performance |
| `v5` + version history with titles ("Added Tests dimension"…) | ⚠️ We can create 5 real versions by editing the body 4 times. All dates will be today, and titles aren't stored (no column). **[?]** See §4 |
| pull %, accept %, Evals 17/20, Stats donut | ❌ Needs eval runs and stats (later milestones), so they're not shown |
| "Custom Mentor" agent | ❌ Doesn't exist here. Its link on `pr-quality-rubric` goes to Performance Reviewer instead |

---

## 2. The skills

Format of every file (`docs/skills-catalog/<name>.md`): frontmatter (`name`,
`description`, `type`) + markdown body. It is exactly what the importer reads, so each
file also works through **Add skill → Import file**.

Token estimates use chars/4, the same as the editor's counter.

### 2.1 `pr-quality-rubric` · rubric · enabled · ~330 tokens
**Description:** Evaluate the PR across correctness, security, tests and scope; report a finding only when the issue is worth the author's time — aim for at most 5 high-signal findings.

```markdown
# PR Quality Rubric

Evaluate the pull request against the following dimensions. For each, return a
finding only when the issue is **worth the author's time** — aim for 5 high-signal
findings, not 50.

## Correctness
- Does the change do what the PR description claims?
- Are edge cases (empty input, nulls, concurrency) handled?

## Security
- Any secrets, tokens, or credentials in the diff?
- Untrusted input reaching a sink (SQL, shell, fetch)?

## Tests
- New branches covered by assertions?
- Are tests meaningful (not just snapshot churn)?

## Scope
- Does the diff stay within the stated intent?
- Flag out-of-scope changes separately rather than blocking.

## Signal over volume
- Merge duplicates: one finding per root cause, listing every affected line.
- Skip what a linter or formatter would catch.
- If more than 5 issues qualify, keep the 5 with the highest impact and mention the
  rest in one sentence of the summary.
```
Body = the screenshot's text 1:1 (Correctness, Security, Tests, Scope) + a short
"Signal over volume" section that makes the "max 5" rule enforceable.

### 2.2 `no-then-chains` · convention · enabled · ~250 tokens
**Description:** House rule: flag new `.then()`/`.catch()` promise chains in TypeScript/JavaScript and ask for `async`/`await` with `try`/`catch` instead; don't flag untouched code.

```markdown
# No .then() chains (house rule)

This codebase writes asynchronous code with `async`/`await`. Promise chains hide error
paths and make control flow hard to follow.

## Flag
- New or modified code that uses `.then(...)`, `.catch(...)` or `.finally(...)` on a promise
  where the enclosing function could be `async`.
- Nested `.then()` inside `.then()` — always flag, it usually loses errors.
- A `.then()` chain without a terminal `.catch()` — note the unhandled rejection.

## Don't flag
- Lines the PR does not touch.
- `Promise.all` / `Promise.allSettled` / `Promise.race` themselves (await them instead of chaining).
- A deliberate fire-and-forget like `void task().catch(log)` when the comment or context
  says the result is intentionally not awaited.
- Library APIs that require a thenable or callback style.

## Report
- Severity: SUGGESTION (style rule), WARNING if the chain swallows or misses an error.
- Show the `async`/`await` rewrite of the flagged lines in the fix.
```

### 2.3 `secret-leakage-gate` · security · enabled · ~420 tokens
**Description:** Block any diff that adds a live credential — `sk_live_`, `rk_live_`, `whsec_`, Supabase `service_role`, AWS keys, GitHub tokens, private keys — or exposes a server secret to the browser via `NEXT_PUBLIC_`.

```markdown
# Secret leakage gate

Treat every credential that enters the diff as a CRITICAL finding: once pushed, it is
in git history and must be rotated.

## Patterns that are always CRITICAL
- Stripe: `sk_live_…`, `rk_live_…` (secret/restricted keys), `whsec_…` (webhook signing secret).
- Supabase: a `service_role` JWT or key (bypasses row-level security) anywhere outside
  server-only code or env files.
- AWS: `AKIA…`/`ASIA…` access key ids with a secret nearby; `aws_secret_access_key`.
- GitHub: `ghp_`, `gho_`, `ghs_`, `github_pat_`.
- OpenAI / Anthropic / OpenRouter keys (`sk-…`, `sk-ant-…`, `sk-or-…`).
- Private keys: `-----BEGIN … PRIVATE KEY-----`.
- Database URLs with an inline password (`postgres://user:pass@…`).

## Browser exposure (Next.js and other frontends)
- `NEXT_PUBLIC_*`, `VITE_*` and `REACT_APP_*` variables are shipped to every visitor.
  Flag any such variable whose name or value suggests a secret (`SECRET`, `SERVICE_ROLE`,
  `PRIVATE`, `sk_live`, `TOKEN`).
- A server secret imported into a client component (`"use client"`) or a file that ends
  up in the client bundle.

## Not a leak
- Test keys (`sk_test_`, `pk_test_`), publishable keys (`pk_live_`), clearly fake
  placeholders (`xxx`, `<your-key>`), and names of env vars without values.
- `.env.example` with empty values.

## Report
- CRITICAL for a real credential: name the file:line, the credential type, and say it
  must be ROTATED (deleting the line is not enough), then moved to the secrets store or env.
- Never repeat the full secret in the finding; show only the first 6 characters.
```

### 2.4 `lethal-trifecta` · security · enabled · ~380 tokens
**Description:** Flag a PR only when one flow combines all three: untrusted content reaching an LLM/agent, that agent's access to private data, and a way to exfiltrate it; name each leg with file:line.

The Security Reviewer prompt already defines the trifecta and says "classify
conservatively". This skill **adds** what the prompt lacks: concrete sources and sinks,
the evidence format, and the mitigations to suggest. It does not repeat the definition.

```markdown
# Lethal trifecta — evidence checklist

Use this together with the trifecta rules in your instructions. Only report
`kind: "lethal_trifecta"` when every leg below has a concrete file:line in the diff
(or in code the diff calls).

## Leg 1 — untrusted content reaches the model
PR titles/bodies/comments, issue text, fetched web pages, uploaded files, emails,
repository file contents, third-party API responses, tool outputs — passed into a
prompt, a system message, or an agent's context.

## Leg 2 — the same agent can read private data
Secrets/env, the database, internal APIs, other users' records, private repositories,
the local file system.

## Leg 3 — a way out
Tools that make HTTP requests, send email/messages, write to a public place (PR
comment, issue, gist), render markdown images/links with attacker-chosen URLs, or
return output an attacker can read.

## Evidence format
- Fill `trifecta_components` with the three legs, each with file:line.
- `evidence`: one sentence on how an attacker-controlled string would travel from leg 1
  to leg 3.

## Mitigations to suggest (pick what fits)
- Remove one leg: no outbound tools for agents that read untrusted content.
- Strip or quote untrusted content; never put it into the system prompt.
- Allow-list outbound domains; disable markdown image rendering of model output.
- Require human approval before any side-effecting tool call.

If any leg is missing or speculative, report a normal `kind: "finding"` (or nothing).
```

### 2.5 `phantom-api-gate` · security · **disabled** · ~330 tokens
**Description:** Flag imports, functions, methods and config options the diff uses but that don't exist in the codebase or the named package version — typical for AI-written code; verify against the repo context before reporting.

Disabled like in the screenshot: without full repo context it gives false positives.
That's the reason to keep it off by default, and it's worth saying in the demo.

```markdown
# Phantom API gate

AI-assisted code often calls functions, imports modules or passes options that do not
exist. They compile in the author's head and fail at runtime — or worse, a hallucinated
package name gets registered by an attacker (slopsquatting).

## Flag
- An import from a local path that is not in the diff and not in the repo map / caller
  context provided to you.
- A method or option on a well-known library that does not exist in its documented API
  (for example `prisma.user.findOneOrFail`, `fs.readFileAsync`, an unknown Fastify
  route option).
- A new dependency in `package.json` whose name looks like a typo of or variation on a
  popular package, or that you don't recognize at all — WARNING: verify it on the registry.
- Environment variables or config keys read by the code but never defined in config
  files or `.env.example` within the diff.

## Before reporting
- Check the repo map and callers context in the prompt: if the symbol exists there,
  do not report.
- If you can't see enough of the repo to be sure, say "could not verify" and use
  SUGGESTION, never CRITICAL.

## Report
- Name the symbol, where it is used (file:line), and why you believe it doesn't exist.
- Severity: WARNING (runtime failure), CRITICAL for an unknown/typo-squatted dependency
  added to the manifest.
```

### 2.6 `test-coverage-nudge` · custom · enabled · ~260 tokens
**Description:** When the PR adds branches or behaviour without tests, suggest the 1–3 most valuable test cases to add — concrete inputs and expected results, not "add more tests".

```markdown
# Test coverage nudge

A gentle reminder, not a gate. When the diff adds logic without matching tests,
suggest the few tests that would protect it best.

## When to nudge
- A new function, branch, error path or bug fix with no test change in the diff.
- A bug fix without a regression test that reproduces the original bug.

## How
- Suggest at most 3 test cases per PR, highest value first: the bug-fix regression
  test, then error paths, then boundaries.
- Each suggestion: test name, input, expected result — in the style of the repo's
  existing tests (Vitest here; `*.it.test.ts` for database tests).
- Don't nudge for pure refactors with unchanged behaviour, generated code, or config.

## Report
- Severity: SUGGESTION. Use one finding that lists the suggested cases, anchored at the
  main changed function.
```
Overlap note: the Test Quality Reviewer's lab skills (`uncovered-branches`,
`edge-cases`) do the strict version of this. `test-coverage-nudge` is the soft one for
the General Reviewer, so they don't compete inside one agent.

---

## 3. Links to agents (order = order in the prompt)

| Agent | Linked skills (in order) | Not linked |
|---|---|---|
| Security Reviewer | 1 `secret-leakage-gate` · 2 `lethal-trifecta` | everything else. **Changed 2026-12-05:** `pr-quality-rubric` dropped — its correctness/tests/scope dimensions and 5-finding cap diluted the OWASP focus |
| General Reviewer | 1 `pr-quality-rubric` · 2 `no-then-chains` · 3 `test-coverage-nudge` · 4 `phantom-api-gate` (linked but globally disabled, so not sent) | — |
| Performance Reviewer | 1 `pr-quality-rubric` | the rest |
| Test Quality Reviewer | not touched; you create it for the lab | — |

Resulting card counts: `pr-quality-rubric` 3 agents; `no-then-chains`, `test-coverage-nudge`,
`phantom-api-gate` 1 agent; `secret-leakage-gate`, `lethal-trifecta` 1 agent.

**[?] Rubric for the Performance Reviewer.** Its prompt says "only performance". The
rubric's Correctness/Security/Tests sections may pull it off-topic. Options:
- (a) link it as planned, matching "3 agents" in the screenshot;
- (b) skip Performance, so the rubric has 2 agents.

My pick: **(b)**. The quality of findings matters more than matching the screenshot.

---

## 4. Decisions needed

1. **Source labels.** The API only allows `manual` and `imported_url`.
   - **(a) Proposed:** match the screenshot where possible without hacks.
     - `phantom-api-gate`, `secret-leakage-gate` and `lethal-trifecta` are created via
       the import endpoint, so they show **Imported**.
     - The rest are **Manual**.
     - "Community" and "Extracted" won't appear.
   - (b) Everything **Manual**.
   - (c) Set `community`/`extracted` with a direct SQL update after creation. It looks
     exactly like the screenshot, but it bypasses the API.
2. **Version history for `pr-quality-rubric`.**
   - **(a) Proposed:** create v1 = "Correctness" only, then 4 edits: +Security, reworded
     Correctness, +Tests, +Scope/cap at 5. That gives v5 like the screenshot. Dates are
     today; titles aren't stored.
   - (b) Only v1.
3. **Where the files live.**
   - **(a) Proposed:** `docs/skills-catalog/*.md` (importable) + this plan.
   - (b) Also add them to the DB seed, so every fresh install has them. The lab says
     skills are created in the UI, so I wouldn't seed.
4. **How to create them.**
   - **(a) Proposed:** a one-off script `docs/skills-catalog/load.sh` that calls the
     running API (`POST /skills`, `/skills/import/preview` + `POST`, `PUT` for versions,
     `POST /agents/:id/skills`). It is idempotent: skips skills that already exist by
     name, and prints what it did.
   - (b) I create them by hand through the API this once, with no script.
5. **Language of skill bodies:** English, like the system prompts. Confirm, or say if
   you want Ukrainian.

---

## 5. After creation — how we check
- Skills page: 6 cards. Types and colours match. `phantom-api-gate` is toggled off.
  Agent counts are as in §3.
- Security Reviewer → Skills tab: "2 of 6 enabled", order secret → trifecta.
- Preview tab of each skill renders the markdown.
- Optional, needs an OpenRouter key: run Security Reviewer on a PR. Trace → Prompt
  assembly shows `## Skills / rules` with 3 `###` blocks; `phantom-api-gate` is absent
  from the General Reviewer's prompt.
- Prompt budget: Security Reviewer gets about 1,130 extra tokens, General about 840.


---

## 6. Wave 2 (added 2026-12-05, after the quick-blog #44 comparison)

Finding from the control runs: on a PR with obvious security bugs, generic security
skills changed little — the base prompt already knows OWASP. A skill pays off when it
carries knowledge the base prompt lacks. So wave 2 adds only that kind:

| Skill | Type | Agent | Why it isn't redundant |
|---|---|---|---|
| `shared-contract-sync` | convention | General | DevDigest-only rule: `vendor/shared` exists twice (server canonical, client copy) + the barrel-import webpack trap |
| `layer-boundaries` | convention | General | DevDigest-only Onion rules per file role (the import checker as a review prompt) |
| `frontend-render-cost` | custom | Performance | The Performance prompt is backend-only (DB, APIs, event loop); nothing about the browser |

- Dropped from the proposal: `unbounded-query-gate` — it repeats the Performance
  prompt's §1 (N+1, missing index, no `limit`, over-fetching) almost word for word.
- The two repo-specific skills self-gate ("applies only when the diff touches …"), so on
  PRs from other repos (quick-blog) they should return nothing. Still ~1k prompt tokens.
- General Reviewer would have had 5 enabled skills — above the 3–4 we consider healthy,
  so `test-coverage-nudge` was unlinked (overlaps the rubric's Tests section). It stays in
  the library, linked to no agent. General: 4 enabled + `phantom-api-gate` (off).
