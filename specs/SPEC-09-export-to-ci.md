# Spec: Export to CI | Spec ID: SPEC-09 | Status: implemented
Supersedes: in [SPEC-06](SPEC-06-agent-performance.md), only for runs from CI: the non-goal "Runs from CI", the term "Findings of a run" and its AC-41 (see AC-43, AC-44 here)

## Problem and why
A reviewer agent works only on the user's machine, so a team cannot rely on it for every pull request. This feature puts the agent's configuration and a runner into a repository through a pull request. GitHub Actions then reviews every PR there and can block a merge, and the studio shows the results.

The author of the task asks for a deliberately simple first version.

## Goals / Non-goals

**Goals**
- A four-step wizard, Target → Preview → Configure → Install, which opens a PR or gives a zip.
- A self-contained workflow with minimal rights that never executes the code of the reviewed PR.
- A check that can be made required: it never passes silently when nothing was reviewed because of a problem.
- Verified results of the CI runs in the studio: a CI Runs page and a CI tab of the agent.

**Non-goals**
- CircleCI, Jenkins and Generic CLI. The lab allows their cards only with working generators, so they are not shown.
- Several agents in one repository.
- Setting the secret, creating the branch rule, removing an installation or deleting old exported files.
- Findings text in the studio. It stays in the GitHub review; CI findings cannot be accepted or dismissed.
- CI runs on the PR page and in the PR list. That area belongs to SPEC-08.
- Project documents, repo-intel context, PR intent and memory in CI reviews.
- Filters on CI Runs, a background job, a published marketplace action, reviews of PRs from forks.

## Terms
- **Target repository** — the repository the agent is exported to.
- **Base commit** — the commit of the target branch that GitHub names in the pull request event.
- **DevDigest's own files** — `.devdigest/**` and `.github/workflows/devdigest-review.yml`.
- **Export branch** — `devdigest/ci`. It belongs to DevDigest.
- **Installation** — a saved export of one agent to one repository. A repeated export updates it.
- **Result** — `devdigest-result.json`, uploaded by the job as a workflow artifact.
- **Accepted result** — a result that passed all checks of AC-33.

## User stories
- **US-1**: As a user, I want to see and adjust what will be exported, so that nothing unexpected gets into my repository.
- **US-2**: As a user, I want the export to arrive as a pull request, so that it is reviewed like any code.
- **US-3**: As a team, we want every PR reviewed in GitHub Actions and a serious finding to block the merge.
- **US-4**: As a repository owner, I want the workflow to have minimal rights and not to leak secrets.
- **US-5**: As a user, I want to see the CI runs in the studio and trust where they came from.
- **US-6**: As a user, I want to see where an agent is installed and whether it needs an update.

## Acceptance criteria (EARS)

### Wizard
- **AC-1** (US-1): WHEN the user clicks "Add to CI" or "Add repository" on the agent's CI tab, the system SHALL open the wizard at step Target with the GitHub Actions card selected and a picker of the repositories imported in the studio.
- **AC-2** (US-1): IF the agent's provider is not OpenRouter, THEN the wizard SHALL not go past Target and SHALL say that CI supports only OpenRouter.
- **AC-3** (US-1): IF the latest export to the chosen repository was of another agent, THEN step Target SHALL warn that this agent will be replaced, naming it.
- **AC-4** (US-1): Step Preview SHALL list every file of the export with its content: the manifest, one file for each skill, an empty `.devdigest/memory.jsonl`, and the workflow. The runner SHALL be listed by name and size only. The step SHALL say which local context is not exported (see Non-goals).
- **AC-5** (US-3): The manifest SHALL be valid by the shared `AgentManifest` schema, which the runner also uses, and SHALL hold the agent's id and version. The skill files SHALL be exactly the skills that a local run of the agent would send, in the same order, each with its own file name.
- **AC-6** (US-1): Only the workflow SHALL be editable. IF the edited text is not valid YAML, uses `pull_request_target`, or does not name the exported agent, THEN the server SHALL refuse the export and the wizard SHALL show the reason.
- **AC-7** (US-1): Step Configure SHALL offer the triggers opened, synchronize (both on at first) and reopened (off at first), and "Post results as": GitHub review (at first), PR comment, or None (exit code only). IF no trigger is selected, THEN Continue SHALL be disabled. Preview and Configure SHALL say in one line that the workflow also always runs when a PR is edited (AC-19); this is not offered as a choice.
- **AC-8** (US-1): WHILE the workflow has manual edits, the controls of AC-7 SHALL be locked, with the text that the workflow was edited by hand and a "Reset to generated" button, which removes the edits and unlocks them.
- **AC-9** (US-4): Step Configure SHALL show `GITHUB_TOKEN` as "ready" and `OPENROUTER_API_KEY` as "ready" or "not set", by asking GitHub only whether a secret with this name exists, or as "can't check" when GitHub does not answer that. No status SHALL block the export.
- **AC-10** (US-3): Step Configure SHALL explain how to block merges: set Fail CI on, then make the check required in the repository's branch rules.

### Install
- **AC-11** (US-2): WHEN the user installs with "Open a PR with these files", the system SHALL put all files in one commit on the export branch and open a PR titled "Add DevDigest CI review" to the repository's default branch. It SHALL never write to the default branch.
- **AC-12** (US-2): IF a PR from the export branch is already open, THEN the system SHALL add the commit to that PR, also when the files are the same as in the default branch but not as in the export branch; otherwise the export branch SHALL start again from the latest commit of the default branch.
- **AC-13** (US-2): WHEN the user installs with "Copy files as a zip", the system SHALL download a zip with the same files and paths as the PR would have.
- **AC-14** (US-1): IF the agent or its skills changed after Preview was made, THEN Install SHALL export nothing and ask the user to look at the new Preview, so that the exported files are always the ones shown.
- **AC-15** (US-2): IF the runner has not been built, THEN Install SHALL be disabled and show the command that builds it. The studio SHALL not build it.
- **AC-16** (US-2): IF GitHub refuses a request, THEN the wizard SHALL stay on Install with all choices kept, a Retry button, and the reason. For missing rights it SHALL name the ones that the token needs: Contents, Pull requests and Workflows (write) and Actions (read).
- **AC-17** (US-2): IF all files are already the same in the export branch when a PR from it is open, or in the default branch when none is open, THEN the wizard SHALL say that this PR (with its link) or the repository is up to date, and make no commit and no PR.
- **AC-18** (US-2): WHEN an export succeeds, the wizard SHALL show the PR link (or that the zip was downloaded) and a reminder to add `OPENROUTER_API_KEY`, and the system SHALL save the installation with GitHub's numeric repository id, the agent's version, the triggers and "Post results as". IF an export fails, THEN no installation SHALL be saved or changed.

### Workflow and check
- **AC-19** (US-4): The generated workflow SHALL run only on `pull_request`, with the types chosen in AC-7 and always also `edited`, without a job-level `if`, because GitHub counts a skipped required check as passed; have only the permissions `contents: read` and `pull-requests: write`; pin each external action to a full commit SHA; refer to no DevDigest marketplace action; give the API key only to the runner's step; and never put text of the PR into a shell command.
- **AC-20** (US-4): The job SHALL take the runner, manifest and skills from the base commit, and SHALL never check out or execute the PR's code.
- **AC-21** (US-3): The check SHALL have the same name in every export, so that it can be required. A new push or edit SHALL cancel the unfinished run of the same PR. A job SHALL end as failed after 15 minutes.
- **AC-22** (US-3): The exported runner SHALL start in a repository whose root `package.json` says `"type": "commonjs"`, says `"type": "module"`, or does not exist.
- **AC-23** (US-3): The workflow SHALL name its agent, and the runner SHALL use the manifest of that agent also when other manifests are in the repository.
- **AC-24** (US-3): The check SHALL pass only in three cases: a review finished below the Fail CI on limit, AC-25, or AC-26. In every other case, also when the runner ends without reporting an outcome, it SHALL fail. The conditions SHALL be checked in this order: AC-25, AC-28, AC-26, AC-27, AC-29; the first one that applies decides.
- **AC-25** (US-3): IF the base commit has no runner or no manifest of the named agent, and the PR comes from the export branch of the same repository, THEN the check SHALL pass with the message that the reviewer is not installed on the base branch yet. For any other PR it SHALL fail with the message to update the PR's branch.
- **AC-26** (US-3): IF the PR changes only DevDigest's own files, THEN the check SHALL pass without requesting the diff and without a model call, and say that there was nothing to review. This holds only while the PR still has the head commit and the base branch that started the job; otherwise the check SHALL fail as outdated, for example when an old job is run again after the base branch was changed.
- **AC-27** (US-3): IF GitHub refuses the diff because it is too large (over 20,000 lines or 300 files), THEN the check SHALL fail without a model call and say that the PR is too large to review and must be split or merged by an owner.
- **AC-28** (US-3): IF the API key is missing, as in a PR from a fork or from Dependabot, THEN the check SHALL fail without a model call, naming `OPENROUTER_API_KEY` and this possible cause.
- **AC-29** (US-3): IF the PR's head commit, read after the diff was fetched, is not the commit that started the job, or its base branch is another one, THEN the runner SHALL fail as outdated, without a model call, a post or a result. A posted review SHALL be attached to the reviewed commit, and a PR comment SHALL name it.
- **AC-30** (US-3): WHEN a review finishes, the runner SHALL post it as configured (review, comment or nothing), and the check SHALL fail if at least one finding is at or above Fail CI on, for all three ways of posting. WHEN the runner passes the check, it SHALL dismiss the change requests that it posted earlier on this PR: only reviews that have DevDigest's marker in the body and the GitHub Actions bot as author. IF a dismissal fails, THEN the runner SHALL show a notice, and the outcome of the check SHALL not change.
- **AC-31** (US-5): WHEN a review finishes, the job SHALL upload a result with only: repository id, PR number, commit SHA, workflow run id and attempt, agent id, name and version, provider, model, runner version, Node version, verdict, number of findings in total, by severity and at or above the limit, grounding summary, tokens, cost and whether it is an estimate, and duration. The runner version SHALL be different for different runner builds.

### Getting the results
- **AC-32** (US-5): WHEN the user opens CI Runs or a CI tab, every 60 seconds while it stays open and visible, and on Refresh, the studio SHALL read from GitHub, with its own token, the workflow runs of the installed repositories: at most the latest 50 of the last 30 days for each. Except on Refresh, it SHALL ask about one repository at most once in 60 seconds, however many tabs are open.
- **AC-33** (US-5): The studio SHALL accept a result only if:
  1. it is valid by the shared schema;
  2. its repository id equals that of the installation and of the workflow run;
  3. its commit SHA equals the run's head commit;
  4. its run id and attempt equal those of the run;
  5. the run was made by `devdigest-review.yml`, on `pull_request`, and not from a fork;
  6. its PR belongs to this repository, and the PR's head branch is the run's branch;
  7. its agent has an installation in this repository.
- **AC-34** (US-5): IF a result fails a check, THEN its run SHALL be listed as "Rejected" with the failed check, and no value of the result SHALL be saved.
- **AC-35** (US-5): Each GitHub run SHALL have one row, also when two tabs read at once. A new attempt SHALL update that row.
- **AC-36** (US-5): The status SHALL be separate from the verdict: "Succeeded" or "No findings" for an accepted result, "Running" for an unfinished job, "Failed" for a job that failed without a result, and "Rejected". A run that was cancelled, or passed without a result (AC-25, AC-26), SHALL not be listed; neither SHALL a run still saved as "Running" more than 24 hours after its start, because its real end can no longer be read.
- **AC-37** (US-5): WHEN a result is accepted, the system SHALL also save it in `agent_runs` with `source = 'ci'`, linked to the agent and not to a PR, with a run trace that holds the values of AC-31 and the link to the job. The PR page and PR list SHALL not change.

### CI Runs, CI tab and statistics
- **AC-38** (US-5): The sidebar's GLOBAL section SHALL have the item "CI Runs", which opens `/ci-runs`. The page SHALL list runs newest first with the start time, repository, PR, agent, verdict, findings, cost, duration, status and a link to the GitHub job, 50 at first and 50 more on each "Show more". An unknown value SHALL be "—", not 0.
- **AC-39** (US-6): The agent editor SHALL have a CI tab (`?tab=ci`) with "Active in N repos", the installations, "Add repository", Fail CI on, and the table of AC-38 for this agent. N SHALL be the installations that have an accepted result and are not replaced.
- **AC-40** (US-6): Each installation SHALL show its repository, "GitHub Actions", the exported agent version, the version of the last accepted result, and one status: "Waiting for the first run", with a link to the export PR if there is one; "Replaced by <agent>", when the repository's last accepted result is of another agent that was exported later; otherwise the status and time of its last run.
- **AC-41** (US-6): IF the manifest or skills generated now differ from the last exported ones, THEN the installation SHALL show "Update available". WHEN the user clicks "Update CI config", the wizard SHALL open with the saved repository, triggers and "Post results as", or without a chosen repository if there are several installations. Its Preview SHALL say that earlier manual edits of the workflow are not carried over. Without installations the button SHALL not be shown.
- **AC-42** (US-6): Fail CI on (never, critical, warning, any) SHALL be on the CI tab and no longer on the Config tab. WHEN the user changes it, the system SHALL save it at once and say that repositories use it only after an update. IF saving fails, THEN the old value SHALL come back with the error.
- **AC-43** (US-5): The run history of the Stats tab SHALL show for a CI run the number of findings saved with the run.
- **AC-44** (US-5): WHERE the period has CI runs, the severity and category cards of the Stats tab SHALL say that findings of CI runs are not included, and SHALL not say "No findings in this period".

### States
- **AC-45** (US-5): WHILE the first load runs, both views SHALL show placeholders without numbers. IF it fails, THEN they SHALL show the error with Retry.
- **AC-46** (US-5): IF reading from GitHub fails for a repository, THEN the views SHALL keep the saved runs and name the repository and the reason; other repositories SHALL still be updated.
- **AC-47** (US-5): IF there are no installations, THEN CI Runs and the CI tab SHALL say that no agent is exported yet and how to export one. IF there are installations but no runs, THEN they SHALL say that the first PR in the repository will start a run.

## Known limits of the security
The user must be told these in the setup guide (AC-48), because the workflow cannot prevent them.
- GitHub takes the workflow file from the PR itself. Someone with write access can change it in a PR, make the check pass, or read the API key. The author of a fork PR can also make the check pass this way, but gets no key. So changes of the workflow need a human review.
- A PR that changes only DevDigest's own files is not reviewed by the agent (AC-26), also when it weakens the gate.
- A completely deleted file is shown to the model, but a finding about it cannot block the merge, because findings must point to lines of the diff.
- A workflow edited by hand in the wizard can lose its protections, for example the run on `edited`; only its YAML, trigger kind and agent are checked (AC-6).
- In a public repository anyone signed in to GitHub can download the result, with its cost and model.

**AC-48** (US-4): The link "GitHub Action setup docs" on step Install SHALL open a guide in this repository with: adding the secret, the token's rights, making the check required, the behaviour for forks and very large PRs, and the limits above.

## Edge cases
| Case | Covered by |
|---|---|
| The first export PR runs its own workflow before anything is on the base branch | AC-25 |
| An update PR contains the new runner, whose diff alone can be over GitHub's limit | AC-26 |
| Replacing an agent: the new manifest is not on the base commit yet | AC-25 |
| The PR that adds the files from a zip has another branch name: its own check fails; expected and described in the guide | AC-25, AC-48 |
| A PR opened before the installation | AC-25 |
| The base branch of a PR is changed: GitHub sends only `edited`, and the PR is reviewed again, so an old green check does not stay for unreviewed changes | AC-19 |
| The agent was renamed after the workflow was edited by hand | AC-6 |
| An open export PR holds an older configuration than the default branch | AC-12, AC-17 |
| An earlier run requested changes and the new one passes: GitHub does not let a comment replace the old request | AC-30 |
| An agent was renamed or replaced: the old manifest stays in the repository unused | AC-3, AC-23 |
| The old export branch still exists after its PR was merged | AC-12 |
| The commit was made but opening the PR failed | AC-12, AC-16 |
| No token, no access, or a demo repository that is not on GitHub: no installation, and no zip, because the repository id cannot be read | AC-16, AC-18 |
| Two skills with the same name | AC-5 |
| CRITICAL found: the GitHub job is red, the status is "Succeeded", the verdict is "Changes requested" | AC-36 |
| Grounding dropped all findings: a valid review without findings | AC-24, AC-30 |
| GitHub refused the post: the check is red, the result is still uploaded and accepted | AC-24, AC-31 |
| A re-run fails after a good attempt: the row becomes "Failed"; the older result is not taken for the new attempt; `agent_runs` keeps the last accepted result | AC-33, AC-35 |
| The result expired on GitHub before it was read: "Failed" with this reason if the job failed | AC-36 |
| A run without a result in a repository with several installations: the agent is "—" | AC-38 |
| The studio was closed for more than 30 days: older runs are not read | AC-32 |
| The repository was deleted and created again under the same name | AC-33 |
| The agent was deleted: its installations go, its saved runs stay with its name | AC-38 |
| A run of an agent made just before it was replaced is still accepted | AC-33 |

## Non-functional
- **Secrets:** the studio never reads, stores, logs or sends the value of `OPENROUTER_API_KEY` to GitHub. No secret is in the manifest, workflow, result, log, trace or posted text.
- **LLM cost:** one review for each trigger, also when only the title or description of a PR is edited, paid by the repository's own OpenRouter key. The studio's part makes 0 model calls.
- **Workspace:** all routes return only data of the user's workspace.
- **Accessibility:** the wizard works with the keyboard, keeps focus inside and closes with Esc; a status is text, not only colour.
- **Texts:** all labels are in `client/messages/en/`.
- **Tests:** no test reaches GitHub or OpenRouter.

## Ownership, contracts and merge order
| Area | Who changes it |
|---|---|
| `server/src/modules/ci/` (**new**) and its routes, `server/src/db/schema/ci.ts` | this feature |
| `agent-runner/` | this feature, after the runner PR |
| `client/src/app/ci-runs/` (**new**), the CI tab (**new**), removal of "CI gate" from the Config tab, CI hooks, `client/messages/en/ci.json`, the texts it needs in `agents.json` and `settings.json` | this feature |
| Contracts `eval-ci.ts` in both `vendor/shared` copies | this feature only |
| New GitHub reads: the GitHub port in `adapters.ts` in both `vendor/shared` copies, `server/src/adapters/github/`, `server/src/adapters/mocks.ts` | this feature |
| `agent-performance` module and Stats tab | this feature, only for AC-43 and AC-44 |
| `reviews` module, multi-run module, Multi-Agent Review pages, PR page, `observability.ts`, run request contracts | SPEC-08; not touched here |
| Shared: `client/src/vendor/ui/nav.ts` and its test, `client/messages/en/shell.json`, `client/src/components/app-shell/helpers.ts`, `server/src/modules/index.ts`, `server/src/db/migrations/`, READMEs | SPEC-08 first, then this feature |
| `server/src/db/schema/runs.ts` | SPEC-08; this feature needs no change there |

**Merge order:** the `agent-runner` PR → SPEC-08 → this branch is updated from `main` → only then its migration is generated and all checks are repeated → this feature. The two worktrees use different databases and ports. This feature does not read the attribution of findings that SPEC-08 adds; the order is needed for migrations and navigation.

**Checks before the merge**
| Where | Commands |
|---|---|
| `server/` | `pnpm typecheck`, `pnpm test` (with Docker for `*.it.test.ts`) |
| repo root | `node .agents/skills/onion-architecture/scripts/check-onion.mjs`, `./scripts/e2e.sh` |
| `client/` | `pnpm typecheck`, `pnpm test` |
| `agent-runner/` | `npm run typecheck`, `npm test`, `npm run build` |
| `mcp/` | `npm run typecheck` |

**Live check** in `ikachura/dev-digest`: export an agent and read the PR by hand → its own check passes by AC-25 → the user adds the secret → merge → make the check required on `main` → a test PR with a CRITICAL problem gets the review, a red check and a blocked merge → CI Runs shows it with the right repository, PR and commit → no secret is in the logs or the result.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| Agent, skills, Fail CI on | `[deterministic: DB]` | `agents`, `agent_skills`, `skills` |
| Repository, default branch | `[deterministic: DB]` | imported repositories |
| Repository id, workflow runs, results, PR data, name of the secret | `[deterministic: GitHub API]` | read with the studio's token; **new** except PR data |
| One commit, open PR, find open PR | `[reused: GitHub adapter]` | `commitFiles`, `openPullRequest`, `findOpenPr` in `server/src/adapters/github/octokit.ts`, unused today |
| Runner | `[reused: agent-runner]` | the built `agent-runner/dist/index.js`, an ES module |
| Findings of a CI review | `[LLM: findings, then grounding]` | `reviewPullRequest` in the job |
| Verdict and exit code | `[deterministic: findings and Fail CI on]` | `reviewer-core/src/output/to-review.ts` |
| Installations, CI runs | `[deterministic: DB]` | `ci_installations`, `ci_runs`: exist, unused; **new** columns needed |
| Contracts | exist, unused; **new** fields needed | `AgentManifest`, `CiExportInput`, `CiInstallation`, `CiRun`, `CiRunStatus`, `CiResultArtifact` in `eval-ci.ts` |
| Export route | **new** | `POST /agents/:id/export-ci`, named in the contracts, not implemented |
| Triggers, way of posting, edits of the workflow | `[user]` | the wizard |

## Untrusted inputs
All of these are data, never commands.
- **Diff, PR title and body, branch names:** go to the model only through the existing untrusted wrapping of `reviewer-core`; never into a shell command (AC-19).
- **Manifest and skills in the repository:** the runner validates the manifest before use.
- **Model output:** only findings that passed grounding are posted; the model's own verdict is ignored.
- **Result:** its author can be anyone who can change the workflow. It is checked by AC-33 and shown as plain text. The checks prove which repository, run and commit it belongs to, not that its numbers are true.
- **GitHub answers and errors:** shown as plain text; links lead only to `github.com`.
- **Edited workflow:** checked by AC-6.

## Design coverage
Files `ci-1` to `ci-5` in `my-learning/hw-07/design/` (not in git). There is no mockup of CI Runs.

| Element or state | Covered by |
|---|---|
| CI tab, "CI deployment", "Active in 2 repos" | AC-39 |
| "Update CI config" | AC-41 |
| "Add to CI", "Add repository" | AC-1 |
| Installation row: repository, GitHub Actions, "succeeded", time | AC-40 |
| Wizard title, subtitle, steps, Back, Continue, close | AC-1; existing `ExportWizardSteps` |
| Card GitHub Actions, "recommended" | AC-1 |
| Cards CircleCI, Jenkins, Generic CLI | Non-goal |
| Preview: list of files, content, "editable" | AC-4, AC-6 |
| Workflow text: `devdigest/review-action@v1`, `actions/checkout@v4`, `OPENAI_API_KEY`, all three triggers on | placeholder; AC-7, AC-19 apply |
| Triggers | AC-7 |
| Secrets expected, "not set", "ready" | AC-9 |
| "Post results as", "recommended" | AC-7 |
| Hint on blocking merges | AC-10 |
| Install: PR card, "5 generated files" | AC-11; the real number of files is shown |
| Install: "Copy files as a zip" | AC-13 |
| "GitHub Action setup docs" | AC-48 |
| Sidebar item CI Runs | AC-38 |
| Tab Evals, sidebar items Memory, Eval Dashboard, Multi-Agent Review; Run Review button; agent list | other features |
| Not drawn: repository picker, provider, replaced agent | AC-1 to AC-3 |
| Not drawn: Fail CI on, version, history | AC-39, AC-40, AC-42 |
| Not drawn: wizard progress, success, errors | AC-14 to AC-18; Install is disabled while it runs |
| Not drawn: loading, error, empty, many runs | AC-38, AC-45 to AC-47 |
| Not drawn: keyboard | Non-functional |
| Not drawn: long names, narrow screen | no special behaviour |

## Decisions
The user delegated the answers to the main session on 2026-12-26 ("decide yourself, recommended options"). The main session chose these; they are not the user's own words.

| Decision | Where |
|---|---|
| One agent per repository; a new one replaces it after a warning | AC-3, AC-23 |
| Runner and configuration come from the base commit | AC-20, AC-25 |
| PRs from forks fail, they are not skipped | AC-28 |
| The result has only numbers and versions | AC-31, AC-43, AC-44 |
| CI runs are not linked to PRs of the studio | AC-37 |
| Reading on open, every 60 seconds and on Refresh | AC-32 |
| Manual edits lock the settings | AC-8 |
| The secret is checked by name | AC-9 |
| "Update CI config" opens the wizard | AC-41 |
| One table without filters | AC-38 |
| Fail CI on moves to the CI tab | AC-42 |
| The runner skips only DevDigest's own files | AC-26; the runner PR already does it |
| A diff that is too large fails the check | AC-27 |

Added after a bug review of the code, also chosen by the main session under the same delegation:

| Decision | Where |
|---|---|
| The workflow always runs on `edited` too; the price is one more review when a title or description is edited | AC-7, AC-19, AC-21 |
| A passing run dismisses DevDigest's own earlier change requests | AC-30 |
| With an open export PR, "up to date" is compared with the export branch | AC-12, AC-17 |
| A "Running" run older than 24 hours is not listed | AC-36 |
| An edited workflow that does not name the exported agent is refused | AC-6 |
| Findings about a completely deleted file, and protections removed by hand in the wizard, are accepted as known limits | Known limits |

## Assumptions
Made while writing, without a question. The approver confirms them.

| Assumption | Where |
|---|---|
| "Not installed yet" passes only for a PR from the export branch; any other PR fails | AC-25 |
| The runner looks at the names of the changed files before it asks for the diff, so that an update PR with a large runner does not fail | AC-26 |
| "Update available" compares the manifest and skills, because an edited skill does not change the agent's version; a new runner build alone does not show it | AC-41 |
| Only accepted results go to `agent_runs`; failed, running and rejected runs are only in CI Runs, because their agent is not certain | AC-34, AC-37 |
| Install is refused when the agent changed after Preview | AC-14 |
| The Stats cards say that CI findings are not included | AC-44 |
| Limits: 15 minutes for a job; 50 runs of 30 days for a repository; 50 rows | AC-21, AC-32, AC-38 |
| A zip also needs read access to the repository on GitHub | AC-18 |

## [NEEDS CLARIFICATION]
None.
