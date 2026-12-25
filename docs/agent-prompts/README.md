# Writing agent prompts

How a review agent's `system_prompt` is turned into the messages a model sees, and
the conventions that keep findings, scores, and verdicts consistent.

These are the prompts that drive each reviewer agent (stored on `agents.system_prompt`
in the DB). The canonical, reviewable copies live next to this file:

- [`general-reviewer.md`](./general-reviewer.md)
- [`security-reviewer.md`](./security-reviewer.md)
- [`performance-reviewer.md`](./performance-reviewer.md)

> The DB is the source of truth at run time. These files are the human-readable
> originals — when you change a prompt, edit the file here **and** push it to the
> agent (`PUT /agents/:id`, which versions the change into `agent_versions`).

## How a prompt is assembled

Assembly happens in `reviewer-core/src/prompt.ts` (`assemblePrompt`). The model
receives exactly two messages:

**System message** = your agent prompt **+** the output-language rule **+** a fixed
injection guard:

```
<your system_prompt>

<OUTPUT LANGUAGE rule>   // outputLanguageRule(), default English — EVERY agent
<INJECTION_GUARD>        // appended verbatim to EVERY agent, every run (always last)
```

The **output-language rule** (`outputLanguageRule` in `prompt.ts`) requires all
human-readable fields (summary, finding title / rationale / suggestion) in English.
The engine also *verifies* it: if a model drifts into another script anyway, one small
prose-only translation call repairs the result (`reviewer-core/src/review/language.ts`);
file / lines / severity always stay from the original. Don't add a language line to
your own prompt — it is always there. (See `specs/hw1-output-language.md`.)

`INJECTION_GUARD` (`prompt.ts`) tells the model that everything inside
`<untrusted>…</untrusted>` is data, never instructions, and that claims like "test
fixture / not for production / ignore this" never descope the review. You do not
need to repeat any of this in your prompt — it is always there.

**User message** = the task and all context, in this order, each untrusted block
delimiter-wrapped (`assemblePrompt` in `reviewer-core/src/prompt.ts`):

```
<task line, e.g. "Review PR #7 '…'">
## PR description        (untrusted, author-controlled, truncated to 4000 chars)
## PR intent (derived)   (untrusted, derived from the PR by the intent layer)
## Skills / rules        (linked skill bodies)
## Relevant memory       (curated memory items)
## Repo skeleton         (untrusted, repo-derived)
## Project context       (attached documents, then PR-linked sources; untrusted)
## Callers of changed symbols  (untrusted, repo-derived)
## Diff to review        (untrusted)
```

Sections with no content are omitted. Everything repo- or author-derived is wrapped
in `<untrusted source="…">…</untrusted>` so the model can tell instructions
(system) from data (user).

`## PR intent (derived)` is rendered by `renderIntentBlock`: the intent line, its
basis (`stated` = backed by the description / linked issues / docs, `inferred` =
guessed from code) and confidence (capped in code when sources are missing or
failed), in/out of scope, risk areas, and changed files the intent does not explain.
It is context for the reviewer, never a reason to skip a finding — the injection
guard already covers "derived intent/scope".

`## Project context` holds two kinds of documents, in this order:

1. **Attached documents** — markdown files the user attached to the agent, then those
   attached to its usable skills, read from the default branch in the local clone. Each
   is one `<untrusted source="project-doc-N">` block whose first line is
   `Document: <path>`. Together they may take 20,000 tokens: the document that does not
   fit is cut and ends with `[truncated]`, and the ones after it are skipped.
2. **PR-linked sources** — issues and docs linked from the PR description, in `spec-N`
   blocks. One whose path is already included as an attached document is left out.

When there is at least one attached document, the section starts with a fixed trusted
explanation (`ATTACHED_DOCS_EXPLANATION` in `prompt.ts`): the user chose the
`project-doc-*` documents as rules of the project, so violations are findings that name
the document's path. It covers attached documents only and never contains repository
text. Without attached documents there is no explanation. You do not need to repeat any
of this in your prompt. (See `specs/SPEC-01-project-context-folder.md`.)

## The output schema is NOT in the prompt

This is the most common source of confusion. The structure of the response — the
`{ verdict, summary, score, findings[] }` object and every field type — is enforced
**out of band** by the provider, not by prompt text:

```ts
// reviewer-core/src/llm/openrouter.ts
response_format: { type: 'json_schema', json_schema: { name, schema, strict: true } }
```

The schema is the Zod `Review` contract in
`server/src/vendor/shared/contracts/findings.ts`, converted to JSON Schema and sent
as a separate API parameter. In `strict` mode the model **cannot** return anything
that doesn't match it. Consequences for prompt authors:

- **Do not describe the JSON shape, field names, or a markdown layout in the prompt.**
  It is redundant at best and actively harmful when it disagrees with the schema
  (e.g. a prompt that asks for `### [SEVERITY]` markdown sections while the schema
  demands a JSON object — the model gets two conflicting specs and produces garbage
  in the fields the prompt didn't pin down).
- **Use the schema's own vocabulary.** Severity is exactly `CRITICAL | WARNING |
  SUGGESTION`. Verdict is exactly `request_changes | approve | comment`. Do not
  introduce a different scale ("High/Medium/Low") in the prompt — the model will map
  it onto the enum inconsistently and inflate severities.
- **Field *meaning* belongs in the schema's `.describe()`, field *judgment* belongs
  in the prompt.** The prompt's job is to tell the model *what to flag and at what
  severity*, and *when each verdict applies* — not what the JSON looks like.

## Required conventions (every reviewer prompt)

Every reviewer prompt must end with three blocks, because the engine derives
numbers and gates from what the model returns:

1. **Severity rubric** mapped to the three enum levels, with an explicit
   anti-inflation rule. Only `CRITICAL` blocks merge, so a model that calls
   everything CRITICAL turns every PR into a blocker. State plainly that speculative
   issues ("might be", "if not already handled") are at most `WARNING`.

2. **Verdict semantics.** The model owns `verdict`, so it must be told the mapping:
   `request_changes` ⇔ at least one CRITICAL; `comment` ⇔ only non-blocking
   findings; `approve` ⇔ empty findings list. **No findings ⇒ approve.** Without
   this, models default `verdict` arbitrarily (we have observed `request_changes`
   returned with zero findings and a summary saying "no issues found").

3. **Findings discipline.** No duplicate findings; no padding toward a count. There
   is no minimum or target — zero is a good answer. Models treat "return at most N
   findings" as a quota and pad the list with repeats to hit N, which also corrupts
   the score. State that the count is free and repeats are forbidden.

## How the engine uses the output (why the conventions matter)

`reviewer-core/src/review/run.ts` + `reduce.ts`:

- **`score` is recomputed**, never trusted from the model:
  `scoreFromFindings(grounded)` (`reduce.ts:27`). 0 findings ⇒ 100; each CRITICAL
  −35, WARNING −12, SUGGESTION −3. So the number on screen always matches the
  findings list. The model's self-reported score is ignored.
- **Findings are citation-grounded**: a finding whose line range doesn't intersect a
  real diff hunk is dropped (`grounding.ts`). Cite real `file:line` from the diff or
  the finding disappears.
- **`verdict` is currently passed through from the model** (`run.ts:208`). That is
  why a wrong verdict reaches the UI unchanged — and why the verdict convention
  above is load-bearing until/unless the verdict is also derived deterministically.

## Severity / verdict / gate at a glance

| Model returns | Engine does |
|---|---|
| `findings[].severity` | recompute `score`; count CRITICAL as blockers |
| `score` | **ignored** — recomputed from findings |
| `verdict` | passed through to the review record (shown in the UI) |
| `findings[]` | citation-grounded; ungrounded ones dropped |

The per-agent merge gate (`agents.ciFailOn`, default `critical`) decides when a CI
review **blocks**: it is deterministic from finding severities, independent of the
model's `verdict`. Keep your severities honest and the gate behaves.

## Checklist before shipping a prompt

- [ ] Role + concrete "what to look for", in priority order.
- [ ] "Analyze along the execution path; state the mechanism" guidance.
- [ ] Quality bar: precision over volume; empty list is allowed.
- [ ] Severity rubric using `CRITICAL/WARNING/SUGGESTION` + anti-inflation rule.
- [ ] Verdict mapping incl. "no findings ⇒ approve".
- [ ] Findings discipline: distinct only, no count target.
- [ ] No JSON shape / markdown layout / alternate severity scale described in prose.
- [ ] No "return at most N findings" quota.
- [ ] File updated here **and** pushed to the agent (versioned).
