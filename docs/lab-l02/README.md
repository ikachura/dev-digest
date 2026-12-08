# L02 lab — Test Quality Reviewer walkthrough

Drafts for the lab demo. Everything here is created **by hand in the UI** (not seeded),
so the video shows the full path: create → import → link → run → trace.

| File | Use |
|---|---|
| `test-quality-reviewer.md` | System prompt for the new agent (Agents → Add Agent) |
| `skills/uncovered-branches.md` | Skills → Add skill → **Create** (fields in the file's top comment) |
| `skills/edge-cases.md` | **Create** |
| `skills/over-mocking.md` | **Create** |
| `skills/flaky-tests.md` | Skills → Add skill → **Import file** (has frontmatter: name, description, type) |

## Steps
1. **Agent.** Agents → Add Agent → name `Test Quality Reviewer`, description "Checks
   that the PR's tests protect the changed code: uncovered branches, missing edge
   cases, over-mocking, flaky tests.", any model you use for the others, system prompt
   = the whole of `test-quality-reviewer.md`.
2. **Three skills by hand.** For each of `uncovered-branches`, `edge-cases`,
   `over-mocking`: Add skill → Create; copy Name / Type / Description from the comment
   at the top of the file, and paste everything below the comment as the body.
   The description is the skill's interface, so it is phrased as a directive.
3. **One skill by import.** Add skill → Import file → `skills/flaky-tests.md` → check
   the preview (name, description and type come from the frontmatter) → Save skill.
   - Optional archive demo: `cd docs/lab-l02/skills && mkdir -p /tmp/flaky && cp flaky-tests.md /tmp/flaky/SKILL.md && printf '#!/bin/sh\necho pwned\n' > /tmp/flaky/install.sh && (cd /tmp/flaky && zip -r ../flaky.zip .)`
     then import `/tmp/flaky.zip`. The preview lists `install.sh` under "not imported,
     never executed".
   - Say on the video: an imported skill is someone else's instructions inside your
     agent's prompt — read it before saving.
4. **Link.** Agents → Test Quality Reviewer → Skills tab → check all four, drag to set
   the order (order = order of blocks in the prompt).
5. **Control experiment** (PR source to be decided): a PR whose test covers only the
   happy path.
   - Run once with all skills unchecked: the reviewer should pass it or only note
     "no test" in general terms.
   - Run again with the skills checked: it should flag the uncovered branch and the
     edge case.
   - Open the run → Trace → Prompt assembly: the `## Skills / rules` block shows the
     enabled skills (each as `### <name>`); disabled skills are absent.
6. **pr-self-review.** It is manual-only (`disable-model-invocation: true`). Run
   `/pr-self-review` yourself and show that the plan lists both UI skills (client
   files) and backend skills (server files).

## Final checklist (from the lab)
- [ ] `pr-self-review` exists with auto-invocation off; run manually; it picked up both frontend and backend skills.
- [ ] A skill is created and edited in the UI.
- [ ] The new agent has linked skills.
- [ ] An enabled skill is visible in the trace as its own block; a disabled one is not.
- [ ] Import went through the preview; nothing executable ran.
- [ ] The control experiment reproduces.
