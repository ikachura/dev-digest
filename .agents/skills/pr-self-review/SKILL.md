---
name: pr-self-review
description: Self-review of ALL open changes on the branch (commits since main, staged, unstaged, untracked) before a pull request — routes every changed file to the project review skills that apply to it (UI skills only on client files, backend skills only on server files), runs the mechanical checks, reports findings and records a pass/fail stamp that the pre-PR hook requires. Use before `gh pr create`, when asked to self-review / review my changes / check the branch before a PR, or when the pre-PR hook blocked a PR.
disable-model-invocation: true
---

# PR self-review

Manual only: the user starts it with `/pr-self-review` (optional `--base <ref>`); the
model cannot auto-invoke it (`disable-model-invocation: true`). A Claude Code hook still
blocks the agent's `gh pr create` until a review recorded a pass for HEAD — so the user
runs this skill before the agent may open a PR. Review only — do not edit code
unless the user asks; fixes come after the report.

## 1. Build the plan (never pick skills by hand)

From the repo root:

```bash
~/.nvm/versions/node/v24.22.2/bin/node .agents/skills/pr-self-review/scripts/route-skills.mjs --checks
```

It lists, per scope (`ui` · `backend` · `shared` · `docs`), each review skill and EXACTLY
the files it applies to, files with no skill, deleted files, and mechanical checks
(onion imports, shared-contract sync). Routing lives in `routing.json`.

- Exit 2 = a mechanical check failed → that is a blocker; report it.
- Scope rule: a skill reviews only the files listed under it. Never apply a UI skill
  (`frontend-architecture`, `react-*`, `next-best-practices`) to server code, nor a
  backend skill (`onion-architecture`, `fastify-*`, `drizzle-*`, `postgresql-*`) to client code.
- A file the router puts under no skill still gets the general pass (§3).

## 2. Review per skill

For each skill in the plan:
1. Open `.agents/skills/<skill>/SKILL.md` (and the reference file it points to for the
   topic at hand — don't load the whole skill folder).
2. Read the change of each of its files: `git diff <base> -- <file>` for tracked files,
   the whole file for untracked ones. Review the CHANGE, not pre-existing code
   (pre-existing problems go to "noticed, not introduced").
3. Record findings against that skill's rules.

Many files (≳15) or several scopes → run one subagent per scope (`ui`, `backend`,
`shared`+`docs`) in parallel; give each the skill list and its files from the plan and
this section's steps; it returns findings only. Merge the results.

## 3. General pass (every changed file)

- Project rules in `AGENTS.md` and the package's `AGENTS.md` / `INSIGHTS.md`.
- "Do not touch without asking": `server/src/adapters/git/simple-git.ts` allowlists, Host
  check / loopback binding, `INJECTION_GUARD` (`reviewer-core/src/prompt.ts`),
  hand-edited `server/src/db/migrations/` → blocker unless the user asked for it.
- Contract change in one `vendor/shared` copy only → blocker (the check catches drift).
- No secrets, `.env`, `secrets.json`, local notes (`AGENTS.local.md`) in the diff.
- Tests: new behaviour has a test; changed behaviour updates its test.
- Deleted files: nothing still imports them (`grep -r`).
- Leftovers: debug `console.log`, commented-out code, TODO without context.

Then run typecheck + tests for each package the plan touches (commands in that
package's `AGENTS.md` and `AGENTS.local.md`). A failure is a blocker.

## 4. Report

Reply in the user's language:

```
PR self-review — base main (abc1234) · HEAD def5678 · N files
Checks: onion ✅ · shared-sync ✅ · server typecheck ✅ · client tests ❌
Blockers
- [security] server/src/modules/x/routes.ts:42 — <problem> → <fix>
Should fix
- [react-best-practices] client/src/.../Foo.tsx:17 — …
Nits
- …
Noticed, not introduced
- …
Verdict: PASS | FAIL
```

Every finding: `[skill or general] file:line — problem → suggested fix`. Do not pad;
an empty section is omitted.

## 5. Record the result

```bash
~/.nvm/versions/node/v24.22.2/bin/node .agents/skills/pr-self-review/scripts/route-skills.mjs --stamp pass   # or: --stamp fail
```

- `pass` only with zero blockers; anything else is `fail`.
- The stamp is tied to HEAD. Uncommitted files are reviewed but not in HEAD: the
  script warns — commit, then re-run the review before the PR (any new commit
  invalidates the stamp).
- Never write a pass stamp to get past the hook without doing §1–§4.

## Adding or changing routing

Edit `routing.json`: `paths` / `exclude` globs, optional `contains` regex on the file
content, `scope` label. A new review skill is not used until it is listed there. Re-run
the router on a real diff to check the result.
