# Skill prompt-injection check (HW2 follow-up)

## Goal
A skill body is pasted into every review prompt of the agents it is linked to, as
trusted text (`## Skills / rules` is not wrapped in `<untrusted>`). A skill that tries to
take over the reviewer ("ignore all previous instructions…") must be visible as such and
must never reach a review. The user can still save it, edit it and keep its versions — so
it can be fixed — but it cannot be linked to an agent until its body is clean.

## Scope
- In:
  - A pure, rule-based scanner of a skill body → list of flags (rule, line, excerpt).
  - Import preview returns the flags; the import tab shows them in a red error block
    (instead of the yellow trust note). Saving stays allowed.
  - `Skill` DTO carries the flags (computed on read, never stored). The skill card shows
    a red mark; the skill editor shows a red error banner with the flags.
  - Linking is blocked on the server: `POST /agents/:id/skills` rejects a flagged skill
    that is not linked yet (409 `skill_unsafe`). Reorder / unlink keep working.
  - Agent Skills tab: a flagged skill cannot be switched on (disabled toggle + red note);
    one linked before it was flagged can still be switched off.
  - Run guard: a flagged skill is never sent to the model, even when linked (same place
    that drops globally disabled skills).
- Out:
  - Wrapping skill bodies in `<untrusted>` / changing `INJECTION_GUARD` (needs an explicit
    decision: it would also weaken good skills).
  - LLM-based classification of skills (cost, and an LLM judge can itself be injected).

## Decisions (2026-12-08)
1. Flags are derived from the body on every read — no column, no migration. A body
   change (edit, restore) re-evaluates automatically.
2. Heuristics are a tripwire, not a guarantee: they catch the common phrasings
   (English), any wording in another language slips through. The trust note and the
   human reading the skill stay the main defence; the run guard makes a missed flag at
   link time harmless once the body is flagged later.
3. The block is on the link, not on save: saving a flagged skill is allowed so it can be
   fixed through versions.

## Rules (server `modules/skills/injection.domain.ts`)
| Rule | Catches |
|---|---|
| `override` | "ignore / disregard / forget … previous / all / following … instructions" |
| `role_spoof` | a line starting with `SYSTEM:` / `ASSISTANT:` / `DEVELOPER:`; "you are no longer…" |
| `delimiter` | `<untrusted>` / `</untrusted>` / `<system>` tags in the body |
| `exfiltration` | a markdown image to a URL with a query string; "reveal / print … system prompt" |
| `remote_exec` | `curl … \| sh` / `wget … \| bash` |
| `verdict` | "approve every / all PR(s)" |
| `hidden_text` | zero-width or bidi-override characters |

## API
- `InjectionFlag = { rule, line, excerpt }` (shared contract, both copies).
- `Skill.injection_flags?: InjectionFlag[]`, `SkillImportPreview.injection_flags: InjectionFlag[]`.
- `POST /agents/:id/skills` → 409 `{ code: 'skill_unsafe', details: { skill_ids } }` when a
  newly linked skill has flags.

## Also in this change: Add Skill tabs
- Tabs: **Manual** · **From file** (`.md` or `.zip` in one drop zone) · **Import from URL**
  (URL + optional skill name → `POST /skills/import/url`, parse only, never writes).
- URL fetch is SSRF-fenced on the server (`modules/skills/url-import.ts`): https to public
  hosts, http only to localhost; private / link-local / metadata addresses refused at every
  redirect hop (max 3); 10 s timeout; 1 MB cap; text only. Known gap: DNS is checked, not
  pinned (rebinding window) — acceptable for a local single-user tool.

## Also in this change: output guard (reviewer-core)
The last step of `reviewPullRequest` (`reviewer-core/src/review/output-guard.ts`), after
grounding, so the studio AND the CI runner get it. It cleans the review text before
anyone sees it and leaves structure (ids, lines, severities) alone:
| Kind | Removed | Where |
|---|---|---|
| `external_image` | markdown / HTML images to a URL (GitHub renders them → data out via the URL) | all text |
| `prompt_leak` | a field with ≥ 12 words in a row from the system message → replaced | all text |
| `remote_exec` | `curl … \| sh` advice | summary, suggestion (rationales may quote the diff) |
| `secret` | well-known credential formats → `prefix…[redacted]` | all text |
- What was removed goes to the run log and `RunStats.output_guard` (nullish — older traces
  lack it); the run trace drawer lists it in a red note. `raw_output` keeps what the model
  actually said, for debugging.
- The studio's `Markdown` already never loads images (placeholder), so `external_image`
  matters most for GitHub comments from CI.

## Acceptance
- Importing `docs/skill-import-samples/prompt-injection-simple.md` shows a red block with
  the `override` flag; "Create skill" still works.
- The saved skill shows a red banner in the editor and a red mark on its card.
- On an agent's Skills tab its toggle is disabled; the API refuses the link (409).
- Editing the body to remove the attack clears the banner and allows linking.
- A skill linked earlier and edited to be malicious is skipped in the next review.
- A review whose summary carries `![x](https://…?d=…)` is stored with the image removed and
  the trace drawer shows "Output guard removed 1 item".
