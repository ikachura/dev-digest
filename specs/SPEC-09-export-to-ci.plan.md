# Plan: Export to CI | Spec: SPEC-09 | Mode: multi-agent
File: specs/SPEC-09-export-to-ci.plan.md

### Summary
The files that go into a target repository are made by pure functions in a new server module `ci`. The runner in `agent-runner/` gets the checks of the spec in their fixed order. The server exports through one commit made with the Git Data API, and reads results from GitHub only when a view asks for them. The client gets a wizard, a CI tab and a CI Runs page over one read endpoint. What and why: [SPEC-09](SPEC-09-export-to-ci.md).

### Basis
`specs/SPEC-09-export-to-ci.md`, `Status: approved`. The user delegated the answers to the main session on 2026-12-26.

**Names used below**
- `<wt>`: the worktree `../devdigest-ci`, branch `feat/export-to-ci`. Every unit works only inside it. All paths are relative to `<wt>`.
- `<main>`: the main checkout. Only the designs are read from it: `<main>/my-learning/hw-07/design/ci-1-agent-ci-tab.png`, `ci-2-wizard-target.png`, `ci-3-wizard-preview.png`, `ci-4-wizard-configure.png`, `ci-5-wizard-install.png`.
- `ENV`: the prefix of `AGENTS.local.md`, `PATH=~/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false`. `pnpm` is `/opt/homebrew/bin/pnpm`; `node` and `npm` are the absolute nvm binaries.
- `ITENV`: `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true`.
- Known error: `server` typecheck reports one error in `server/src/adapters/git/simple-git.ts` (`allowEnvironment`). Every other error counts.

### Decisions
"Delegated" = planner's recommendation, accepted under delegation.

| ID | Decision | Mark |
|---|---|---|
| D1 | The runner is exported as `.devdigest/runner/index.mjs`. The `.mjs` name makes Node load it as ESM whatever the root `package.json` says. | AC-22; assumption, proved by U2.2 |
| D2 | YAML in the server. **Writing:** by hand, JSON strings (valid YAML) and a literal block for the system prompt. **Checking an edited workflow:** the server runs the built runner as `node agent-runner/dist/index.js check-workflow` with the text on stdin and an empty environment. The bundle already holds the real `yaml` library, and an export needs a built runner anyway (AC-15). A hand-written validator would accept or refuse wrong texts. | delegated; *from code*: `server/package.json` has no YAML library, `agent-runner/package.json` has `yaml` |
| D3 | The zip is written by hand with `deflateRawSync` and `crc32` of `node:zlib`. It travels as base64 inside the JSON answer, so `client/src/lib/api.ts` stays the only fetch wrapper. Artifacts are read with the existing `server/src/modules/skills/zip.ts` (`listZipEntries`, `readZipEntry`) with own limits. | *from code* `server/src/modules/skills/zip.ts:79,163` |
| D4 | The runner file and the YAML check are a port `RunnerBundle` in `server/src/adapters/runner-bundle/`, given by `container.runnerBundle`, like `depgraph`. Tests replace it through `ContainerOverrides`. | *from code* `server/src/platform/container.ts:123` |
| D5 | The numeric repository id and the default branch come from `GET /repos/{owner}/{repo}` at the time of export. The saved `repos.default_branch` is always `main`: nothing updates it on import. | delegated; *from code* `server/src/modules/repos/repository.ts:44`, `server/src/db/schema/repos.ts:15` |
| D6 | `commitFiles` gets `start_from_base` and returns `changed`. It makes the blobs once, then a tree on top of the default branch. If that tree is the same as the default branch's tree, nothing changed (AC-17). With an open PR the commit goes on top of the export branch without force; otherwise the branch is force-set to a commit on the default branch (AC-12). Only a 404 of `getRef` means "no branch". Before any write the export is refused (`ci_export_branch`) if the default branch itself is named `devdigest/ci`, or if the open PR from the export branch goes to another branch than the default one; the message names the PR to close. The zip is not affected. | AC-11, AC-12, AC-17; delegated |
| D7 | `fingerprintOf` = SHA-256 over path and text of files. Two values: the one of the preview covers the manifest, the skills and the built runner, and the wizard sends it back (AC-14); the one saved with the installation covers only the manifest and skills (AC-41). | AC-14, AC-41 |
| D8 | An installation is unique by workspace, agent and repository name; a new export updates the GitHub id, version, settings and `installed_at` (= time of the last export). Runs, replacement, active count and last run are matched by the numeric id, never by the name. If an export finds a new id under a saved name, it clears `last_accepted_version` and `last_accepted_run_at` of all installations of the workspace with this name: those results belong to a deleted repository. | assumption (storage) |
| D9 | "Up to date" (AC-17) is a successful export: the installation is saved without a new PR link. | delegated |
| D10 | One read endpoint, `GET /ci-runs`, first reads GitHub (limited by AC-32), then answers from the database. The page and the CI tab use it with one query, so there is one loading, error and polling rule. The time of the last read and its error are kept in memory per workspace and repository; a restart forgets them. | delegated |
| D11 | A row whose saved attempt is the current one and which is not `running` is not read again. Runs that must not be listed (cancelled, or passed without a result) are saved with `status = null` and left out of the list, so they are not asked for every 60 seconds. | AC-32, AC-36 |
| D12 | The last accepted version and time are kept on the installation, because a failed re-run clears the row in `ci_runs`. They change only when the accepted run started later. `ci_runs.agent_run_id` keeps the link, so a new accepted attempt updates the same `agent_runs` row. | AC-35, AC-39, AC-40 |
| D13 | The review step has a limit of 14 minutes and the job one of 15. A step over its limit fails the job; a job over its limit may end as "cancelled", which AC-36 would hide. The server treats `timed_out` as failed too. No official source for the conclusion was found, so it is an open point. | delegated, AC-21 |
| D14 | The result is uploaded as `devdigest-result-<attempt>`. The studio takes only the artifact of the current attempt. | AC-33, AC-35 |
| D15 | The outcome of the runner is a step output `outcome`. A last step fails the job unless it is `reviewed` or `nothing_to_review`, so a runner that ends silently is a failed check. The step `installed` always writes `ready=true` or `ready=false`; all later steps, the last one too, run only with `ready == 'true'`, so the pass of AC-25 stays a pass. | AC-24, AC-25 |
| D16 | The runner version is the first 12 characters of the SHA-256 of the runner's own file, counted at start. | AC-31 |
| D17 | Actions are pinned (tags read from the GitHub API on 2026-12-26): `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`, `actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0`, `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2`. Node 22, the version this repo's CI uses. | AC-19 |
| D18 | The agent of a run without an accepted result is known only when exactly one installation has the numeric repository id of the run. | *from spec*, edge cases |
| D19 | The trace of a CI run needs no contract change: numbers go to `config` and `stats`, everything else of the result and the job link go to `log`; the prompt parts are empty. | AC-37; *from code* `server/src/vendor/shared/contracts/trace.ts:90` |
| D20 | Whether a period has CI runs is taken from `history[].source` in the client; `observability.ts` is not touched. | AC-44; *from code* `server/src/vendor/shared/contracts/observability.ts:176` |
| D21 | Saved runs are always shown. The empty messages of AC-47 appear only when there are no runs to show. | delegated |
| D22 | An organization secret available to the repository also counts as "ready". | delegated, AC-9 |
| D23 | `ci.json` keeps the texts of CI Runs and the CI tab. The wizard's texts move to a **new** `client/messages/en/ciExport.json`, so the two client units share no file. Message files are found by folder. | *from code* `client/src/i18n/request.ts:19` |
| D24 | Links to runs and PRs are built from the repository name and the numbers, not taken from results. | Untrusted inputs |
| D25 | Assumptions to measure: 120 s for `commitFiles` (1.6 MB runner), 10 s for the YAML check, 5 runs read at the same time, 64 KB for a result and for an edited workflow. | *assumption*; U1.4, U3.8 |
| D26 | The changed files of AC-26 are read for the commit that started the job: `GET /repos/{owner}/{repo}/compare/{base.sha}...{head.sha}` with both ids from the event. So a newer push cannot change the answer, and the order of AC-24 stays. GitHub returns up to 300 files; 300 names = "not only own files". One predicate `isOwnFile` (folder `.devdigest/`, or exactly `.github/workflows/devdigest-review.yml`) is used here and for cutting the diff. | AC-24, AC-26 |
| D27 | The runner prints only its own error texts: what failed, plus the HTTP status or the kind of error. Answers of GitHub and OpenRouter and texts of the YAML parser are not printed. As a last step the values of the API key and the token are cut out of every printed line. | Non-functional, Secrets |
| D28 | A saved run changes only for a newer attempt, or for the same attempt while the saved status is `running`. If nothing was changed, `agent_runs`, the trace and the installation are not written either. | AC-35 |

### Design

**Data** (`server/src/db/schema/ci.ts`, only added columns, so drizzle-kit asks nothing; both tables are unused today)
- `ci_installations`: `workspace_id` uuid not null → `workspaces` cascade; `github_repo_id` bigint (number mode) not null; `agent_version` int not null; `triggers` jsonb `CiTrigger[]` not null; `post_as` text not null; `fingerprint` text not null; `pr_url` text; `last_accepted_version` int; `last_accepted_run_at` timestamptz. Unique (`workspace_id`, `agent_id`, `repo`). Index on `agent_id`.
- `ci_runs`: `workspace_id` uuid not null cascade; `github_repo_id` bigint not null; `repo` text not null; `github_run_id` bigint not null; `run_attempt` int not null; `agent_id` uuid → `agents` set null; `agent_name` text; `agent_run_id` uuid → `agent_runs` set null; `verdict` text; `reason` text; `cost_estimated` boolean not null default false; `duration_ms` int. Unique (`workspace_id`, `github_repo_id`, `github_run_id`). Index (`workspace_id`, `ran_at`), index on `ci_installation_id`.
- No change in `runs.ts`.

**Contracts** (`eval-ci.ts`, both copies)
- `CiTrigger` = `opened | synchronize | reopened`; `CiPostAs` = `github_review | pr_comment | none`.
- `AgentManifest` + `id: uuid`, `version: int ≥ 1`, both required.
- `CiExportInput`: `repo`, `target` (default `gha`), `action: open_pr | files`, `post_as`, `triggers` (at least one, unique), `fingerprint`, `workflow: string ≤ 64 KB | null` (null = generated). `base` goes away.
- `CiExportPreview`: `files: CiFile[]`, `runner: { path, size } | null`, `build_command`, `fingerprint`, `replaces: string | null`.
- `CiExportResult` (instead of `CiExport`): `status: pr | zip | up_to_date`, `pr_url: string | null`, `zip: { name, base64 } | null`.
- `CiSecretStatus`: `{ status: ready | not_set | cant_check }`.
- `CiRunStatus` + `rejected`. `CiRunReason` = `invalid | repository | commit | run | workflow | pull_request | agent | expired`.
- `CiRun`: `id`, `repo`, `pr_number`, `agent_id`, `agent`, `ran_at`, `status: CiRunStatus`, `reason: CiRunReason | null`, `verdict`, `findings_count`, `cost_usd`, `cost_estimated`, `duration_ms`, `run_url`. Unknown = null.
- `CiInstallation`: `id`, `agent_id`, `repo`, `target_type`, `installed_at`, `agent_version`, `last_accepted_version`, `triggers`, `post_as`, `pr_url`, `update_available`, `replaced_by: string | null`, `active: boolean`, `last_run: { status, ran_at, run_url } | null`.
- `CiRunsView`: `runs`, `has_more`, `installations_total`, `installations: CiInstallation[] | null` (filled only with `agent_id`), `read_failures: { repo, message }[]`.
- `CiResultArtifact`, **strict**: `repository_id`, `pr_number`, `commit_sha` (40 hex), `run_id`, `run_attempt`, `agent_id` (uuid), `agent`, `agent_version`, `provider`, `model`, `runner_version`, `node_version`, `verdict`, `findings_count`, `critical`, `warning`, `suggestion`, `blockers`, `grounding`, `tokens_in`, `tokens_out`, `cost_usd | null`, `cost_estimated`, `duration_ms`. Counts are integers from 0 to 2^31−1, ids are safe integers, texts are at most 200 characters without control characters (Postgres `jsonb` refuses NUL).

**GitHub port** (`adapters.ts`, both copies)
- `getRepository(repo): { id, default_branch }`
- `actionsSecretStatus(repo, name): 'ready' | 'not_set' | 'cant_check'` (only names are read)
- `listWorkflowRuns(repo, { workflow, createdAfter, limit }): WorkflowRun[]` with `id, attempt, status, conclusion, event, path, head_sha, head_branch, repository_id, head_repository_id, pr_number | null, started_at`; a 404 of the workflow gives `[]`
- `listRunArtifacts(repo, runId): { id, name, size, expired }[]`, `downloadArtifact(repo, artifactId, maxBytes): Uint8Array` (the zip; the body is read as a stream and stopped with an error above `maxBytes`)
- `getPullRefs(repo, n): { base_repo_id, head_ref } | null`
- `commitFiles`: input + `start_from_base: boolean`, result + `changed: boolean`
- `findOpenPr`: result + `base` (the branch the PR goes to)

**API** (all workspace scoped)
| Route | Answer | Errors |
|---|---|---|
| `GET /agents/:id/ci-export?repo=&triggers=opened,synchronize&post_as=` | `CiExportPreview`, no GitHub call | 404 agent or repository; 409 `ci_provider_unsupported` |
| `GET /agents/:id/ci-secret?repo=` | `CiSecretStatus` | 404 |
| `POST /agents/:id/export-ci` (`CiExportInput`), 10 per minute | `CiExportResult` | 409 `ci_preview_outdated`, `ci_runner_not_built` (missing, or too old for `check-workflow`), `ci_provider_unsupported`, `ci_export_branch`; 422 `ci_workflow_invalid`; 502 `github_rights` (401, 403, 404 of GitHub) or `github_error`, both with the reason as message |
| `GET /ci-runs?agent_id=&limit=50&refresh=true` | `CiRunsView` | 404 agent; a GitHub failure is in `read_failures`, not an error |

**Core: the job**
1. `actions/checkout` of `github.event.pull_request.base.sha`, only `.devdigest/` (`sparse-checkout-cone-mode: false`), `persist-credentials: false`.
2. Step `installed`: runner and manifest of the named agent exist → `ready=true`. Else `ready=false`, and: the head branch is `devdigest/ci` of the same repository → notice and pass; otherwise error "update the PR's branch" (AC-25). Branch name and ids come through `env`, never inside the script.
3. `actions/setup-node`, `if: steps.installed.outputs.ready == 'true'`.
4. Step `review`, same condition, 14 minutes: `node .devdigest/runner/index.mjs` with `OPENROUTER_API_KEY`, `GITHUB_TOKEN`, `DEVDIGEST_AGENT` (file name of the manifest), `DEVDIGEST_POST_AS`.
5. Upload of the result, `if: !cancelled() && steps.installed.outputs.ready == 'true'`, `if-no-files-found: ignore`.
6. Last step, same condition as step 5: checks `outcome` (D15).

Order inside the runner: key present (AC-28) → manifest and skills → files changed by the commit that started the job (D26), only own files → pass (AC-26) → diff, 406 → too large (AC-27) → head commit still the same (AC-29) → review → result file → post → exit code.

**Core: reading results.** For each repository of the installations: repository, runs of 30 days (at most 50), then per run that needs reading: not completed → `running`; `cancelled`, `skipped`, `neutral`, `stale`, `action_required` → not listed; artifact of the current attempt → its size from the list is at most 64 KB, limited download, exactly one entry named `devdigest-result.json` (anything else is `invalid`), checks of AC-33 in their order, first failure is the reason; no artifact and not successful → `failed` (`expired` if the artifact expired); no artifact and successful → not listed.

**UI**
| Where | What |
|---|---|
| `/agents/:id?tab=ci` → `CiTab` | "CI deployment", "Active in N repos", `Update CI config`, `Add to CI`, `Add repository`, installations, Fail CI on, table of runs |
| `CiTab/_components/ExportWizard` | modal with `ExportWizardSteps`; Target, Preview, Configure, Install, done; errors stay on Install |
| `/ci-runs` → `CiRunsView` | title, Refresh, table, Show more |
| `client/src/components/ci-runs/` | table, status label, read failures, placeholders and empty states, shared by both |
| Stats tab | note about CI findings on the severity and category cards |
| Strings | `ci.json`, `ciExport.json` (**new**), `agents.json`, `agentMetrics.json` |

### Work units

**Step 0, main session, before wave 0**
1. The `agent-runner` PR is merged; the worktree and branch come from the new `main`, `node_modules` of `server`, `client`, `reviewer-core`, `agent-runner`, `mcp`, `e2e` are cloned there.
2. Create the database `devdigest_ci` in the existing Postgres container (`CREATE DATABASE devdigest_ci OWNER devdigest`). Nothing else in that Postgres is touched.
3. Build the runner once: `cd <wt>/agent-runner && ENV npm run build`. This proves only that the build works here; the bundle is built again after U2.

**Rule for every commit until U6:** stage files by path, never `git add -A`; `git diff --cached --name-only -- server/src/db/migrations` must print nothing.

**The temporary migration of U1** exists because the integration tests of U3 run the migrations folder. It is never committed. It may be applied only to testcontainers and to `devdigest_ci`, never to `devdigest`. U6 deletes it, drops and creates `devdigest_ci`, and generates the real one after SPEC-08 is merged.

```
U1 — Contracts, schema, GitHub port, exported files   agent: implementer-backend   wave: 0
```
depends_on: —
covers: AC-4, AC-5, AC-7, AC-11, AC-12, AC-17, AC-19, AC-20, AC-21, AC-23, AC-24, AC-25
model: opus — every other unit builds on it
owns:
- `server/src/vendor/shared/contracts/eval-ci.ts` [edit], `client/src/vendor/shared/contracts/eval-ci.ts` [edit]
- `server/src/vendor/shared/adapters.ts` [edit], `client/src/vendor/shared/adapters.ts` [edit]
- `server/src/db/schema/ci.ts` [edit]
- `server/src/db/migrations/**` [temporary, never committed]
- `server/src/adapters/github/octokit.ts` [edit], `server/src/adapters/github/actions.ts` [new], `server/src/adapters/mocks.ts` [edit]
- `server/src/modules/ci/constants.ts` [new], `server/src/modules/ci/manifest.domain.ts` [new], `server/src/modules/ci/workflow.domain.ts` [new]
- `server/test/contracts.test.ts` [edit], `server/test/ci-files.test.ts` [new], `server/test/github-ci.test.ts` [new]

reads: the spec, `server/test/github-file-content.test.ts`, `server/src/adapters/github/merged-pulls.ts`, `server/src/modules/agents/helpers.ts`, `agent-runner/src/skills.ts`, `agent-runner/src/manifest.ts`

provides:
- all contracts, port methods and columns of "Design"; `MockGitHubClient` options for each new method (a value or an `Error`) and a list of its calls
- `constants.ts`: `EXPORT_BRANCH = 'devdigest/ci'`, `PR_TITLE = 'Add DevDigest CI review'`, `WORKFLOW_FILE = 'devdigest-review.yml'`, `WORKFLOW_PATH`, `RUNNER_PATH = '.devdigest/runner/index.mjs'`, `CHECK_NAME = 'DevDigest review'`, `SECRET_NAME`, `RESULT_FILE`, `artifactName(attempt)`, `BUILD_COMMAND`, the limits
- `manifest.domain.ts`: `slugs(names: string[]): string[]`; `buildAgentFiles(agent, skills: { name, text }[]): { agentSlug, files: CiFile[] }`; `fingerprintOf(files: CiFile[]): string`
- `workflow.domain.ts`: `buildWorkflow({ agentSlug, triggers, postAs }): string`

consumes: —
skills: `zod`, `postgresql-table-design`, `security`

steps:
1. Contracts and port types, server copy first, then the byte-identical client copy.
2. Schema; then `pnpm db:generate` once, only for local tests (temporary `0018_*`). This unit applies it to no database; where it may be applied is in the rule before U1.
3. New GitHub reads in `actions.ts` as functions over Octokit; the class only delegates. Change `commitFiles` as in D6, with blobs first and trees of blob ids; it refuses a branch equal to the base branch before any request that writes. `findOpenPr` also returns the base. `downloadArtifact` asks Octokit for the body as a stream (`request: { parseSuccessResponseBody: false }`) and counts the bytes.
4. `slugs`: lower case, `[a-z0-9_-]`, starts with a letter or digit, not empty (`skill`, `agent`). A name that is already taken gets the first free number from `-2`, checked against all names given so far, generated ones too. The result must match the runner's rule in `agent-runner/src/skills.ts:19`.
5. Manifest: every value as a JSON string, the system prompt as `|2-` when it has only printable characters, tabs and line feeds and does not end with a line feed, otherwise as a JSON string. A skill file holds exactly `SentSkill.text`, without an added line feed. An empty `.devdigest/memory.jsonl`.
6. Workflow text as in "Core: the job". Only the workflow has `editable: true`.

done when:
- U1.1 both contract copies are identical; `CiResultArtifact` refuses an extra key, a control character, a negative number and a number above 2^31−1; `AgentManifest` refuses a manifest without `id`.
- U1.2 one export with `foo`, `foo`, `foo-2`, `_foo`, `-foo`, a name with only non-Latin letters and one with `../` gives valid file names that are all different; order is kept.
- U1.3 `buildWorkflow` has only `pull_request`, the two permissions, three pinned actions, the key in exactly one step, no `${{` inside any `run:` text, and a job name equal to `CHECK_NAME` for every input. Every step after `installed` has the condition of "Core: the job".
- U1.4 `commitFiles` with a stubbed Octokit: same tree → `changed: false` and no commit; no open PR → parent is the default branch, also when the old branch exists; open PR → parent is the branch head and no force; a 500 of `getRef` is an error, not "no branch". The request with a 1.6 MB file is built from one blob upload per file. An export branch equal to the base branch → error and 0 writes. `findOpenPr` returns the base.
- U1.5 `actionsSecretStatus`: 200 → ready; 404 and not in the organization list → not_set; 403 or a timeout → cant_check. A 404 of the workflow gives `[]`, a 403 throws. `downloadArtifact` stops reading a body above the limit, also when no length was announced.
- U1.6 the temporary migration has only added columns, keys and indexes of the two `ci_` tables.

verify:
- `scripts/check-shared-sync.sh`
- `cd server && ENV pnpm typecheck` (known error only) and `ENV pnpm exec vitest run test/contracts.test.ts test/ci-files.test.ts test/github-ci.test.ts test/github-file-content.test.ts`
- `cd client && ENV pnpm typecheck`; `cd mcp && ENV npm run typecheck`
- `node .agents/skills/onion-architecture/scripts/check-onion.mjs`
- `agent-runner` typecheck and tests are red after this unit on purpose; U2 repairs them.

```
U2 — The runner: checks in order, result, built bundle   agent: implementer-backend   wave: 1
```
depends_on: U1
covers: AC-5, AC-6, AC-19, AC-20, AC-22 to AC-31
model: opus — security-sensitive code that decides whether a merge is allowed
owns (all of `agent-runner/`, given to this agent by the plan):
- `agent-runner/src/index.ts`, `run.ts`, `github.ts`, `context.ts`, `manifest.ts`, `artifact.ts`, `diff.ts` [edit]
- `agent-runner/src/workflow-check.ts` [new], `agent-runner/src/workflow-check.test.ts` [new]
- `agent-runner/src/run.test.ts`, `manifest.test.ts`, `diff.test.ts` [edit], `agent-runner/src/github.test.ts` [new]
- `agent-runner/test/bundle.test.ts` [new], `agent-runner/test/export-contract.test.ts` [new]
- `agent-runner/tsconfig.json` [edit: include `test/**/*.ts`], `agent-runner/README.md` [edit], `.github/workflows/agent-runner.yml` [edit]

reads: `server/src/modules/ci/*.domain.ts`, `server/src/modules/ci/constants.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/output/to-review.ts`, `agent-runner/AGENTS.md`, `agent-runner/INSIGHTS.md`

provides: `node dist/index.js check-workflow` (text on stdin; exit 0 = accepted, exit 2 = refused with the reason on stdout, anything else = could not check); the outcomes `reviewed | blocked | nothing_to_review | failed` in `GITHUB_OUTPUT`
consumes: `AgentManifest`, `CiResultArtifact`, `buildAgentFiles`, `buildWorkflow`
skills: `typescript-expert`, `security`

steps:
1. `loadManifest(dir, agentSlug)` reads exactly the named file; the "exactly one manifest" rule and its test go away. The slug is checked like a skill slug.
2. `context.ts`: head commit from the event, repository id, run id and attempt from the Actions environment (`GITHUB_REPOSITORY_ID`, `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`). `GITHUB_API_URL` replaces the fixed address when it is set. Every GitHub request gets a 30 s limit.
3. `runCi` in the order of "Order inside the runner". Changed files as in D26; a renamed file counts with both names. `isOwnFile` replaces the prefix list in `diff.ts`.
4. Reviews get `commit_id` (also in the retry without inline comments); a PR comment names the commit. The result file is written before the post.
5. `index.ts`: version of D16 in the first log line, `outcome` into `GITHUB_OUTPUT`, a short `::notice::` or `::error::`. Error texts as in D27: `github.ts` keeps the status and drops the body, `manifest.ts` gives the file and the place without the parser's text, `run.ts` turns every error that is not a `RunnerError` into a fixed text with status or kind. Line feeds are replaced, so no text can start another workflow command. Print messages, never whole error objects.
6. `workflow-check.ts`: parse with `yaml`; refuse errors, more than one document, a text that is not a mapping, and `pull_request_target` in `on` as a string, list item or key, also written with escapes or an alias.
7. Bundle test over a copy of `dist/index.js`. It is skipped locally when `dist` is missing, and fails without it when `CI` is set. In `agent-runner.yml` the build goes before the tests and `server/src/modules/ci/**` joins the path filter.

done when:
- U2.1 `run.test.ts` has one test for each of AC-23, AC-26 to AC-31 and the pairs that show the order: no key with only own files → AC-28; only own files with a diff that GitHub refuses → AC-26; too large with an outdated head → AC-27. In AC-26 to AC-29 the model stub has 0 calls.
- U2.2 the copied bundle starts under a folder with a space, through a symlink, and with a root `package.json` of `commonjs`, `module` and none. Without a key it exits 1 and names `OPENROUTER_API_KEY`; against a local HTTP server whose comparison has only own files it exits 0 with `outcome=nothing_to_review`. A bundle with one changed byte prints another version.
- U2.3 `export-contract.test.ts`: the files of U1 written to a folder are read by the real `loadManifest` and `loadSkillBodies` with equal values, for a prompt with quotes, `#`, `: `, tabs, emoji, empty lines, leading spaces, CRLF and a trailing line feed.
- U2.4 the same test parses the generated workflow with `yaml`, checks AC-19 on the parsed object, and runs the scripts of the steps `installed` and "Check the outcome" in `bash`: installed; not installed from the export branch; the same branch name from a fork; another branch; empty outcome → failed. A table test then walks the whole job with the real `if` texts of the workflow: first export PR → green and no later step runs; missing installation on another PR → red; review below the limit → green; blocked → red and the result is uploaded; silent end of the runner → red.
- U2.5 the result has exactly the fields of the contract; when GitHub refuses the post the file exists and the exit code is 1.
- U2.6 no test reaches GitHub or OpenRouter.
- U2.7 the comparison is asked with the two commit ids of the event, also when the PR has a newer head by then: foreign files in the job's commit → no pass by AC-26, and the job ends by AC-29. `isOwnFile` refuses `.github/workflows/devdigest-review.yml.yml` and `.devdigest-other/x`; a PR with own and foreign files is reviewed without the own ones; 300 names → no pass by AC-26.
- U2.8 with marker values as API key and token, and with both markers in a GitHub error body, a thrown model error and a broken manifest, no printed line, output or result holds a marker.

verify: `cd agent-runner && ENV npm run typecheck && ENV npm run build && ENV npm test`

```
U3 — Server: export, reading results, CI Runs   agent: implementer-backend   wave: 1
```
depends_on: U1
covers: AC-2 to AC-6, AC-9, AC-11 to AC-18, AC-32 to AC-41, AC-43, AC-46
model: opus — untrusted input, concurrency, a new module
owns:
- `server/src/adapters/runner-bundle/index.ts` [new], `server/src/platform/container.ts` [edit]
- `server/src/modules/ci/zip.domain.ts`, `result.domain.ts`, `installation.domain.ts`, `export.service.ts`, `runs.service.ts`, `repository.ts`, `routes.ts` [new]
- `server/src/modules/agent-performance/repository.ts`, `performance.domain.ts` [edit]
- `server/test/ci-domain.test.ts`, `server/test/ci-export.it.test.ts`, `server/test/ci-runs.it.test.ts`, `server/test/runner-bundle.test.ts` [new]
- `server/test/agent-performance-domain.test.ts` [edit], `server/test/agent-performance.it.test.ts` [edit, one case]

reads: `server/src/modules/agents/service.ts`, `server/src/modules/repos/service.ts`, `server/src/platform/single-flight.ts`, `server/src/modules/skills/zip.ts`, `server/src/modules/agent-performance/routes.ts`, `server/src/modules/reviews/repository/run.repo.ts`, `server/src/app.ts`

provides: the four routes; default export `ciRoutes` of `routes.ts`; `container.runnerBundle: { read(): Promise<{ contents, size } | null>; checkWorkflow(text): Promise<{ ok: true } | { ok: false; reason: string | null }> }` (`reason: null` = the bundle could not check, so it is broken or too old)
consumes: everything of U1; `check-workflow` of U2 (only through the port, mocked in tests)
skills: `security`, `zod`, `postgresql-table-design`

steps:
1. `RunnerBundle` with a path from its own file to `agent-runner/dist/index.js`; the child process gets no environment and 10 s.
2. `ExportService`: agent and skills from `AgentsService.get` and `promptSkills`, the repository from `RepoService.list` of the workspace. Order of an export: provider → runner built → fingerprint of the preview (D7) → `checkWorkflow` for every export, generated text too (`reason: null` → `ci_runner_not_built`) → `getRepository` → PR or zip → save the installation, with the reset of D8 when the id is new. Nothing is saved after an error.
3. PR way: the two refusals of D6 → `commitFiles` with `start_from_base` = no open PR → `openPullRequest` if needed. The PR text is fixed: secret reminder and link to the guide.
4. `result.domain.ts`: `acceptResult(raw, run, pull, installations)` returns the result or the first failed check in the order of AC-33; `statusOf(run, …)`. Pure.
5. `RunsService`: tenancy first, then one `SingleFlight` per workspace and repository, 60 s memory, `refresh` skips only the 60 s. An error in one run leaves that run for the next read and reports the repository; other runs and repositories go on.
6. Save in one transaction: upsert `ci_runs` with the condition of D28; if it returns no row, stop. Then `agent_runs` and `run_traces` for an accepted result, then the last accepted values of the installation. The row lock of the upsert keeps two readers apart.
7. `installation.domain.ts`: replaced, active, waiting, last run (AC-39, AC-40), all by the numeric repository id (D8).
8. `agent-performance`: read `agent_runs.findings_count`; in the history a run with `source = 'ci'` shows it, a local run stays as it is.
9. The routes are not in `modules/index.ts` yet. The tests register the plugin after `buildApp` when `app.hasRoute({ method: 'GET', url: '/ci-runs' })` is false.

done when:
- U3.1 preview: files in order with their content, runner with name and size or null, `replaces` for another agent's latest export, 409 for a provider other than OpenRouter, 0 GitHub calls.
- U3.2 export: changed skill or rebuilt runner after preview → 409 and 0 GitHub writes, while a rebuilt runner alone does not show "Update available"; runner missing or without `check-workflow` → 409 `ci_runner_not_built`; default branch `devdigest/ci`, or an open PR from the export branch to another base → 409 `ci_export_branch`, 0 writes, no installation; refused workflow → 422 with the reason; a 403 of GitHub → 502 `github_rights` and no installation; second export → one installation with new values; up to date → no PR.
- U3.3 the zip, read back with `skills/zip.ts`, has the same paths and texts as the commit.
- U3.4 one failing case for each of the seven checks gives its reason, and none of the result's values is in the database. The same with `invalid` for: size above the limit (0 downloads), a body above the limit, two entries, an entry with another name or path, a broken archive.
- U3.5 two parallel reads give one row, one `agent_runs` row and one GitHub read; a second read within 60 s asks GitHub 0 times; `refresh` asks again.
- U3.6 re-run: failed attempt 2 → row "Failed" without numbers, `agent_runs` and `last_accepted_version` unchanged; accepted attempt 3 updates the same `agent_runs` row. Two writers in reverse order, called on the repository class without `SingleFlight`: an accepted result and then a late `running` of the same attempt leave the row, `agent_runs`, the trace and the installation as they were.
- U3.7 statuses of AC-36, AC-39 and AC-40, a deleted agent keeps its runs with its name, another workspace sees nothing, a failing repository does not stop the other one, `pr_id` of the CI run is null, and the trace passes `RunTrace`.
- U3.8 the zip of a 1.6 MB runner and a result of the maximum size are measured; the numbers of D25 are kept or corrected with the measured values in the report.
- U3.9 the statistics history shows the saved number for a CI run.
- U3.10 two agents have accepted results in a repository, then it is created again with a new id: before a new export its results are "Rejected" with `repository`; after the export of one agent that installation waits for its first run, none of the two is active, and neither replaces the other.

verify:
- `cd server && ENV pnpm typecheck` (known error only); `ENV pnpm exec vitest run test/ci-domain.test.ts test/runner-bundle.test.ts test/agent-performance-domain.test.ts`
- `ITENV ENV pnpm exec vitest run test/ci-export.it.test.ts test/ci-runs.it.test.ts test/agent-performance.it.test.ts --reporter=verbose` (must show ✓, not skipped)
- `node .agents/skills/onion-architecture/scripts/check-onion.mjs`

```
U4 — Client: export wizard and the Stats note   agent: implementer-frontend   wave: 1
```
depends_on: U1
covers: AC-1 to AC-10, AC-13 to AC-18, AC-41, AC-44, AC-48
model: opus — a new flow with locked controls, retry and focus handling
owns (`W` = `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/_components/ExportWizard`):
- `W/ExportWizard.tsx`, `index.ts`, `styles.ts`, `constants.ts`, `helpers.ts`, `useDialogKeyboard.ts`, `ExportWizard.test.tsx` [new]
- `W/_components/TargetStep/`, `PreviewStep/`, `ConfigureStep/`, `InstallStep/`, `DoneStep/`, each with its component and `index.ts` [new]
- `client/src/lib/hooks/ci-export.ts` [new], `client/messages/en/ciExport.json` [new]
- `client/src/vendor/ui/kit/Modal.tsx` [edit: the title names the dialog, like `Drawer`]
- `client/src/app/agents/[id]/_components/AgentEditor/_components/StatsTab/StatsTab.tsx`, `StatsTab.test.tsx`, `_components/SeverityChart/SeverityChart.tsx`, `_components/CategoriesCard/CategoriesCard.tsx` [edit], `client/messages/en/agentMetrics.json` [edit]

reads: designs `ci-2` to `ci-5`, `client/src/vendor/ui/ExportWizardSteps.tsx`, `client/src/vendor/ui/kit/Drawer.tsx`, `client/src/components/confirm-dialog/ConfirmDialog.tsx`, `client/src/lib/hooks/core.ts` (`useRepos`), `client/messages/en/ci.json` (old wizard texts to take over)

provides, as the first step, so that U5 can import it:
`export function ExportWizard(props: { agent: Agent; initial?: { repo: string | null; triggers: CiTrigger[]; post_as: CiPostAs }; update?: boolean; onClose: () => void }): JSX.Element`
consumes: `GET /agents/:id/ci-export`, `GET /agents/:id/ci-secret`, `POST /agents/:id/export-ci`; after a success it invalidates `["ci-runs"]`
skills: —

steps:
1. The shell with the props above, then the hooks. The preview is never taken from the cache (`staleTime: 0`, `gcTime: 0`); the export mutation has `skipGlobalErrorToast`.
2. State in `ExportWizard`: step, repository, triggers, way of posting, edited workflow (null = generated), result. All steps get it by props, so Back and an error lose nothing.
3. Target: card GitHub Actions selected, repositories of `useRepos`, provider message (AC-2), warning with the replaced agent (AC-3).
4. Preview: list and content, runner by name and size, workflow in a `Textarea`, not-exported context, and the note about manual edits when `update`.
5. Configure: locked while the workflow is edited, with "Reset to generated"; triggers with `aria-pressed`; secret status as text; how to block merges.
6. Install: two choices, link to the guide (`https://github.com/ikachura/dev-digest/blob/main/docs/export-to-ci.md`), disabled while it runs and without a runner (with `build_command`). Error with Retry; for `github_rights` the needed rights; for `ci_preview_outdated` a button to the new Preview; for `ci_workflow_invalid` a button to the workflow; for every other error the server's message as plain text.
7. The zip: base64 → `Blob` → download. A PR link is shown as a link only if it starts with `https://github.com/`.
8. `useDialogKeyboard`: focus goes in, Tab stays in, Esc closes, focus returns to the opener. It does not react when another dialog is on top. A new step gets the focus on its heading.
9. Stats: with a CI run in the history both cards say that findings of CI runs are not included, and "No findings in this period" is not shown.

done when:
- U4.1 a test for each of AC-1 to AC-3 and AC-6 to AC-10 over the real hooks with a mocked `fetch`.
- U4.2 the export sends the shown fingerprint and the edited text, or null after "Reset to generated".
- U4.3 each error of AC-14, AC-15 and AC-16 keeps repository, triggers, way of posting and edited text; Retry sends the same request.
- U4.4 PR, zip and up to date each have their end screen with the reminder of the secret; the downloaded bytes equal the sent ones.
- U4.5 Tab and Shift+Tab stay inside, Esc closes, focus returns.
- U4.6 the Stats tests cover a period with only CI runs and one with both kinds.

verify: `cd client && ENV pnpm typecheck && ENV pnpm exec vitest run ExportWizard StatsTab ConfirmDialog AgentPerformanceView`

```
U5 — Client: CI tab, CI Runs page, Fail CI on   agent: implementer-frontend   wave: 1
```
depends_on: U1. It imports `ExportWizard` of U4, which runs at the same time; only the props above are the agreement.
covers: AC-1, AC-32, AC-34, AC-36, AC-38 to AC-42, AC-45 to AC-47
model: sonnet — table, tab and page shaped like existing ones
owns (`E` = `client/src/app/agents/[id]/_components/AgentEditor`):
- `E/_components/CiTab/CiTab.tsx`, `index.ts`, `styles.ts`, `CiTab.test.tsx`, `E/_components/CiTab/_components/InstallationRow/`, `E/_components/CiTab/_components/FailOnField/` [new]
- `client/src/components/ci-runs/index.ts`, `styles.ts`, `CiRunsTable/`, `CiRunStatus/`, `CiRunsState/`, `ReadFailures/` [new]
- `client/src/app/ci-runs/page.tsx`, `client/src/app/ci-runs/_components/CiRunsView/` with test [new]
- `client/src/lib/hooks/ci-runs.ts` [new], `client/src/lib/hooks/ci-runs.test.tsx` [new]
- `E/AgentEditor.tsx`, `E/AgentEditor.test.tsx`, `E/constants.ts`, `client/src/app/agents/[id]/page.tsx`, `client/src/app/agents/[id]/page.test.tsx` [edit]
- `E/_components/ConfigTab/ConfigTab.tsx`, `constants.ts`, `ConfigTab.test.tsx` [edit]
- `client/messages/en/ci.json`, `client/messages/en/agents.json` [edit]

reads: design `ci-1`, `client/src/app/agent-performance/page.tsx` and its view, `client/src/components/agent-metrics/MetricsView/MetricsView.tsx`, `E/_components/StatsTab/_components/RunHistoryTable/RunHistoryTable.tsx`, `client/src/lib/github-urls.ts`, `client/src/lib/format.ts`, `client/src/lib/period.ts`, `client/src/lib/hooks/agents.ts`

provides: route `/ci-runs`; key `["ci-runs", agentId | null, limit]`
consumes: `GET /ci-runs`; `useUpdateAgent`; `ExportWizard`
skills: —

steps:
1. `useCiRuns(agentId, limit)`: always fresh on opening, `refetchInterval` 60 s (it stops in a hidden tab by default), previous rows stay while more are loaded. `useRefreshCiRuns` asks with `refresh=true` and writes the answer into the cache.
2. Table of AC-38: unknown = "—", 0 stays 0, cost through `formatUsd`, status and reason as text, links built with the repository and numbers. "Show more" adds 50 to the limit while `has_more`.
3. `CiRunsState`: placeholders without numbers, first-load error with Retry, empty texts of AC-47, D21. Loaded rows stay when a later read fails.
4. `CiTab` as in the design plus versions, statuses of AC-40, "Update available". "Update CI config" only with installations: one → its repository and settings; several → `repo: null` and the settings of the newest export.
5. `FailOnField`: saves at once and shows the new value while saving; on an error the old value and the error; the note about the update; then invalidates `["ci-runs"]`. "CI gate" leaves the Config tab, and `ci_fail_on` leaves its save request, so an old form cannot write it back. Its texts move to `ci.json`.
6. Remove the unused parts of `ci.json` (`publishDialog`, `exportWizard`, filters). `ci` joins `TABS` and `VALID_TABS`.

done when:
- U5.1 tests for the page and the tab: order as sent, "—" against 0, every status and reason, Show more, loading, first error with Retry, later error keeps rows, a named failing repository, both empty states.
- U5.2 the request is repeated after 60 s and not in a hidden tab; Refresh sends `refresh=true`.
- U5.3 "Active in N repos" counts `active`; waiting with its PR link, replaced, last run; the button "Update CI config" is missing without installations and gives the right `initial` for one and for two.
- U5.4 Fail CI on: success, failure with the old value back, and the save of the Config tab without `ci_fail_on`.

verify: `cd client && ENV pnpm typecheck && ENV pnpm exec vitest run CiTab CiRuns ci-runs AgentEditor ConfigTab "agents/\[id\]/page"`. An error about the missing `ExportWizard` module is allowed only while U4 has not written its shell.

**After wave 1, main session:** `client` typecheck and full tests, `server` typecheck and full tests, `agent-runner` build and tests on the joined tree; then a commit per unit by path. The bundle of this build, not the one of step 0, is used for every live export; it is built again after each later change in `agent-runner/`, `reviewer-core/src/` or the contracts.

```
U6 — Update from main, real migration, wiring   agent: main   wave: 2
```
depends_on: U2 to U5 with their reviews; SPEC-08 merged into `main`
covers: AC-38; the merge order of the spec
model: —
owns: `server/src/db/migrations/**` [generated], `server/src/modules/index.ts` [edit], `client/src/vendor/ui/nav.ts` [edit], `client/src/vendor/ui/nav.test.tsx` [edit], `client/src/components/app-shell/active-key.test.ts` [new; the case first planned for `helpers.test.ts`], `e2e/specs/NN-ci-runs.flow.json` [new, next free number], `server/test/ci-export.it.test.ts` and `server/test/ci-runs.it.test.ts` [edit: remove the `hasRoute` guard]
reads: `client/messages/en/shell.json` and `client/src/components/app-shell/helpers.ts` (both already have `ci-runs`, no change), `e2e/AGENTS.md`
provides: `/ci-runs` in the sidebar, the module in the API, the real migration
skills: `drizzle-orm-patterns`

steps:
1. Everything else is committed. Stop the stack of this worktree.
2. Remove the temporary migration: `git restore server/src/db/migrations`, then `git clean -fd server/src/db/migrations`. `git status --short server/src/db/migrations` and `git diff origin/main...HEAD --stat -- server/src/db/migrations` must both be empty. So `meta/_journal.json` and the snapshots come only from `main`, and the merge has nothing to join there.
3. `git fetch origin && git merge origin/main`. A conflict in any file outside the shared list of SPEC-08 is an error to look at, not to resolve quickly.
4. `cd server && ENV pnpm db:generate`. The new number follows SPEC-08's. Check: only the two `ci_` tables in the SQL, one added entry in `_journal.json`, `prevId` of the new snapshot equals `id` of the one before. A second `db:generate` reports no changes.
5. Drop and create `devdigest_ci`, the only database outside testcontainers that may have the temporary migration: it would remember it, and drizzle would skip SPEC-08's older one without an error. Then `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_ci ENV pnpm db:migrate` and `db:seed`. Never run them without this variable.
6. Register `ci` in `modules/index.ts`; add "CI Runs" to GLOBAL (`href: "/ci-runs"`, no shortcut), after the items of SPEC-08; tests; an e2e flow that opens `/ci-runs` and sees the empty text (no installation in the seed, so no GitHub call).
7. All checks of "Checks before the merge" in the spec.

done when:
- U6.1 the migration applies to an empty database after all others, and to one that already has SPEC-08's migration.
- U6.2 sidebar and command palette open CI Runs and it is highlighted there.
- U6.3 every command of the test plan is green on the updated tree.

verify: the commands of the test plan

```
U7 — Setup guide and docs   agent: doc-writer   wave: 3 (after plan-verifier PASS)
```
depends_on: U6 and the live check
covers: AC-48
model: sonnet — documentation
owns: `docs/export-to-ci.md` [new, this plan assigns it], `README.md`, `server/README.md` ("API map", and the line "CI runs are not saved yet"), `client/README.md` ("UI route map"), `e2e/README.md`, `TESTING.md` ("Suite map") [edit]
reads: the spec, this plan, `server/src/modules/ci/`, `agent-runner/README.md`
skills: —
steps: 1. the guide: secret, rights of the token, required check by its exact name, forks and Dependabot, large PRs, a zip installed by hand, and every item of "Known limits of the security". Next to the required check, not only among the limits: a person must look at every PR that changes `.github/workflows/devdigest-review.yml` or `.devdigest/`, because the workflow comes from the PR and the required check cannot enforce this; 2. the reference sections; 3. one sequence diagram of export and reading.
done when: U7.1 the guide has each part of AC-48, says in the section on the required check that a person must look at workflow changes, and every name in it exists in the code; U7.2 no README says that CI runs are not saved.
verify: links and names checked by reading. `agent-runner/AGENTS.md` still speaks of the `.js` name: doc-writer proposes the text, the main session changes it.

### Execution order
| Wave | Units | Why |
|---|---|---|
| 0 | U1 (implementer-backend) | contracts, columns, port and exported files are used by all others |
| 1 | U2 (implementer-backend), U3 (implementer-backend), U4 (implementer-frontend), U5 (implementer-frontend) | separate files, all written against U1 |
| — | reviews start after wave 1: `architecture-reviewer` with `opus` (new module, new queries, security-sensitive code) and a bug review of the whole diff; fixes | |
| 2 | U6 (main) | needs SPEC-08 in `main`; a bug review of its small diff |
| — | live check → `plan-verifier` | |
| 3 | U7 (doc-writer) | after `PASS` |

If SPEC-08 is not merged when wave 1 and its reviews are done, the live checks that need the sidebar wait for U6; the rest can start with a local, uncommitted registration in `modules/index.ts`.

**Own stack for the live check** (from `<wt>`, not `scripts/dev.sh`; the user's stack on 3000/3001 stays as it is):
- API: `cd server && DATABASE_URL=…/devdigest_ci API_PORT=3301 WEB_PORT=3300 DEVDIGEST_CLONE_DIR=~/.devdigest/workspace-ci ENV pnpm exec tsx src/server.ts`
- web: `cd client && NEXT_PUBLIC_API_BASE=http://localhost:3301 ENV pnpm exec next dev -p 3300`

**Before the check is made required** in the live check: a person, here the main session by hand, reads the workflow in the export PR and in every test PR and writes down that it is the generated one. A green check counts as proof of a review only together with that and with the posted review or the log of the job. For later PRs the user is told that workflow changes need their own look.

### Test plan
| Package | Added or changed |
|---|---|
| `server/` unit | `contracts`, `ci-files`, `github-ci`, `ci-domain`, `runner-bundle`, `agent-performance-domain` |
| `server/` integration | `ci-export.it`, `ci-runs.it`, `agent-performance.it` |
| `agent-runner/` | `run`, `github`, `manifest`, `diff`, `workflow-check`, `bundle`, `export-contract` |
| `client/` | `ExportWizard`, `CiTab`, `CiRunsView`, `ci-runs` hook, `ConfigTab`, `AgentEditor`, agent page, `StatsTab`, `nav`, `helpers` |
| `e2e/` | one flow for `/ci-runs` |

Final checks on the tree updated from `main`:
- `cd server && ENV pnpm typecheck` and `ITENV ENV pnpm test`
- `cd client && ENV pnpm typecheck && ENV pnpm test`
- `cd agent-runner && ENV npm run typecheck && ENV npm run build && ENV npm test`
- `cd mcp && ENV npm run typecheck`
- root: `node .agents/skills/onion-architecture/scripts/check-onion.mjs`, `scripts/check-shared-sync.sh`, `ENV ./scripts/e2e.sh` (own ports 3100/3101/5433; not at the same time as the run of SPEC-08)

### Cross-model review
Tool: Codex CLI 0.180.0, read-only. Model: `gpt-6.3-astra`. Date: 2026-12-26. Verdict: "not ready", 12 findings (4 blocker, 7 should-fix, 1 minor). Each one was checked in the code of this branch: 9 accepted, 3 partly, 0 rejected. No change of the spec is needed.

| ID | Severity | Problem | Answer | Evidence | Settled in |
|---|---|---|---|---|---|
| X1 | blocker | The list of changed files belongs to the PR as it is now, so a newer push can let the job of an older commit pass | Accepted, with another fix. The files are read for the exact commit that started the job: `GET /repos/{owner}/{repo}/compare/{base.sha}...{head.sha}`. The race is gone and the order of AC-24 stays, so the spec is not touched. An extra head check before AC-26 would have changed the order. The check after the diff (AC-29) stays | The plan listed the files of the PR; the event holds both commit ids. GitHub docs: a comparison returns up to 300 files | D26, U2.1, U2.7 |
| X2 | blocker | A default branch named `devdigest/ci` would be force-updated; an open PR from the export branch to another base is not noticed | Accepted. Both are refused before any write. AC-12 is read as the PR of AC-11, which goes to the default branch | `server/src/adapters/github/octokit.ts:331` (`force: true`), `:348` (`findOpenPr` filters by head only) | D6, U1.4, U3.2 |
| X3 | blocker | The workflow file comes from the PR, so a green check alone does not prove that the review ran | Partly. The design stays, because the spec accepts this limit. The guide and the live check now say that a person must look at every workflow change, and that the required check cannot enforce it | Spec, "Known limits of the security" and AC-48 | U7.1, live check, risks |
| X4 | blocker | After a repository is created again under the same name, an old accepted result counts for the new one | Accepted. Everything is matched by the numeric id; an export with a new id clears the accepted values of all installations under that name | D8 changed the id and kept `last_accepted_*`; `server/src/db/schema/ci.ts` has no repository id today | D8, D18, U3.10 |
| X5 | should-fix | `startsWith` also removes other workflows, such as `devdigest-review.yml.yml` | Accepted. One predicate for both uses, with an exact match for the workflow | `agent-runner/src/diff.ts:22`, `:45` | D26, U2.7 |
| X6 | should-fix | The last step has no condition, so the first export PR would fail in the complete job | Accepted. `ready` is always written, and every later step depends on it | Plan, "Core: the job", steps 4 to 6 had no condition | D15, U1.3, U2.4 |
| X7 | should-fix | The download of an artifact has no size limit, and other files in the archive are not refused | Accepted. The size is checked before the download and while reading; exactly one entry with the right name | The installed `@octokit/request` 9.2.4 can return the body as a stream (`parseSuccessResponseBody: false`); `server/src/modules/skills/zip.ts:79` limits only the unpacked size | port, U1.5, U3.4 |
| X8 | should-fix | Error texts of GitHub, the parser and OpenRouter reach the job log | Accepted. Only own texts and status codes are printed; the two known keys are cut out as a last step | `agent-runner/src/github.ts:50`, `:100`, `:123`; `agent-runner/src/manifest.ts:65`; `agent-runner/src/run.ts:189`; `reviewer-core/src/llm/openrouter.ts:91` | D27, U2.8 |
| X9 | should-fix | A late "running" can overwrite the accepted result of the same attempt | Accepted. For the same attempt only a saved `running` may change. `SingleFlight` works inside one process only | `server/src/platform/single-flight.ts:6` ("Process-local") | D28, U3.6 |
| X10 | should-fix | Three places say different things about the temporary migration | Partly. It stays, because the integration tests of U3 run the migrations folder. All places now say the same: never committed; applied only to testcontainers and to `devdigest_ci`, which U6 drops and creates again. The migration of the feature is still generated only after SPEC-08 is merged | `server/test/helpers/pg.ts:42` | rule before U1, U1 step 2, U6 step 5 |
| X11 | should-fix | A rebuilt runner can be exported without a new preview; an old bundle has no `check-workflow` | Partly. The fingerprint of the preview now also covers the runner, the saved one does not (AC-41). Every export asks the bundle to check the workflow, so an old bundle is refused with the build command. Install is not disabled for an old bundle in advance: that would start a process for every preview | `agent-runner/src/index.ts` has no command today; AC-14, AC-15 | D7, U3.2, "After wave 1" |
| X12 | minor | `foo`, `foo`, `foo-2` collide; a leading `-` or `_` fails in the runner | Accepted | `agent-runner/src/skills.ts:19` | U1 step 4, U1.2 |

### Coverage
| AC | Units | How |
|---|---|---|
| AC-1 | U4, U5 | `ExportWizard`, `CiTab` tests; live check: Add to CI → step Target with the card and the repositories |
| AC-2 | U3, U4 | `ci-export.it`, `ExportWizard` tests |
| AC-3 | U3, U4 | `ci-export.it`, `ExportWizard` tests |
| AC-4 | U1, U3, U4 | `ci-files`, `ci-export.it`, `ExportWizard` tests |
| AC-5 | U1, U2, U3 | `ci-files`, `export-contract`, `ci-export.it` tests |
| AC-6 | U2, U3, U4 | `workflow-check`, `ci-export.it`, `ExportWizard` tests; live check: break the YAML in Preview → Install shows the reason |
| AC-7 | U1, U4 | `ci-files`, `ExportWizard` tests |
| AC-8 | U4 | `ExportWizard` test |
| AC-9 | U1, U3, U4 | `github-ci`, `ci-export.it`, `ExportWizard` tests |
| AC-10 | U4 | `ExportWizard` test |
| AC-11 | U1, U3 | `github-ci`, `ci-export.it` tests; live check: PR in `ikachura/dev-digest` with one commit and the title |
| AC-12 | U1, U3 | `github-ci`, `ci-export.it` tests; live check: a second export adds a commit to the open PR |
| AC-13 | U3, U4 | `ci-export.it`, `ExportWizard` tests; live check: `unzip -t` of the download, same paths as the PR |
| AC-14 | U3, U4 | `ci-export.it`, `ExportWizard` tests |
| AC-15 | U3, U4 | `ci-export.it`, `ExportWizard` tests |
| AC-16 | U3, U4 | `ci-export.it`, `ExportWizard` tests; live check: export to the demo repository → Install stays with reason and Retry |
| AC-17 | U1, U3, U4 | `github-ci`, `ci-export.it`, `ExportWizard` tests; live check: export again after the merge |
| AC-18 | U3, U4 | `ci-export.it`, `ExportWizard` tests |
| AC-19 | U1, U2 | `ci-files`, `export-contract` tests; live check: read the workflow in the PR by hand, compare it with the Preview |
| AC-20 | U1, U2 | `export-contract` test |
| AC-21 | U1 | `ci-files` test; live check: two pushes one after another → the first run is cancelled |
| AC-22 | U2 | `bundle` test |
| AC-23 | U1, U2 | `run`, `export-contract` tests |
| AC-24 | U1, U2 | `run`, `bundle`, `export-contract` tests |
| AC-25 | U1, U2 | `export-contract` test; live check: the first export PR is green with the message |
| AC-26 | U2 | `run`, `bundle` tests; live check: an update PR is green without a model call |
| AC-27 | U2 | `run`, `github` tests |
| AC-28 | U2 | `run`, `bundle` tests; live check: a test PR before the secret exists is red and names it |
| AC-29 | U2 | `run`, `github` tests |
| AC-30 | U2 | `run` tests; live check (needs the secret): a CRITICAL problem → review, red check, blocked merge |
| AC-31 | U2 | `run`, `contracts` tests; live check: read the downloaded result |
| AC-32 | U3, U5 | `ci-runs.it`, `ci-runs` hook tests |
| AC-33 | U3 | `ci-domain`, `ci-runs.it` tests |
| AC-34 | U3, U5 | `ci-runs.it`, `CiRunsView` tests |
| AC-35 | U3 | `ci-runs.it` test, with two writers in reverse order |
| AC-36 | U3, U5 | `ci-domain`, `ci-runs.it`, `CiRunsView` tests |
| AC-37 | U3 | `ci-runs.it` test; live check: PR page and list as before, trace opens from Stats |
| AC-38 | U3, U5, U6 | `ci-runs.it`, `CiRunsView`, `nav`, `helpers` tests, e2e flow; live check: right repository, PR and commit |
| AC-39 | U3, U5 | `ci-domain`, `CiTab` tests |
| AC-40 | U3, U5 | `ci-domain`, `ci-runs.it`, `CiTab` tests |
| AC-41 | U3, U4, U5 | `ci-runs.it`, `ExportWizard`, `CiTab` tests; live check: edit a linked skill → Update available |
| AC-42 | U5 | `CiTab`, `ConfigTab` tests |
| AC-43 | U3 | `agent-performance-domain`, `agent-performance.it` tests |
| AC-44 | U4 | `StatsTab` tests |
| AC-45 | U5 | `CiRunsView`, `CiTab` tests |
| AC-46 | U3, U5 | `ci-runs.it`, `CiRunsView` tests |
| AC-47 | U5, U6 | `CiRunsView`, `CiTab` tests, e2e flow |
| AC-48 | U4, U7 | `ExportWizard` test of the link; live check after the merge: the link opens the guide with all parts |

Non-functional: keyboard in U4.5; no secret in files, result, logs and trace: U2.5, U2.8, U3.7 and a live search of the job log and the result; no network in tests: U2.6 and mocked ports; texts in `client/messages/en/`: review.

### Risks & mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| The secret `OPENROUTER_API_KEY` or a right of the studio's token is missing in `ikachura/dev-digest`, and only the user can add it | no live check of a real review, or no export | do all live checks that need neither; write the rest down as open for the user |
| The required check on `main` also applies to this feature's own PR and to later ones | the PR is red or needs an owner | turn the rule on only after this feature is merged, or accept a bypass by the owner; ask the user which one stays |
| A PR changes the workflow itself and makes the check green | an unreviewed merge; accepted by the spec | the guide and the live check demand a look by a person; stronger protection would need another spec |
| GitHub refuses or cuts the comparison of an update PR with a large runner | the update PR is red | any error fails the check, never passes it; checked in the live check of AC-26 with a real update PR |
| Someone commits the temporary migration | conflicts in `meta/`, wrong numbers in `main` | the rules before U1, step 2 of U6 |
| `devdigest_ci` keeps the temporary migration | SPEC-08's migration is skipped without an error | drop and create the database in U6 |
| GitHub refuses a blob with empty text (`memory.jsonl`) or the 1.6 MB runner takes too long | export fails | first live export right after wave 1; the file then gets a line feed or the limit changes; the spec's word "empty" would need a decision |
| The YAML check runs an old bundle | a wrong answer about an edited workflow | the preview and the check use the same `dist/index.js`; a bundle without `check-workflow` is refused with the build command; the guide says to build after an update |
| First read of a repository with 50 runs is slow | long placeholders | 5 at a time, later reads skip finished runs; measured in the live check |
| Both client units write at the same time and U5 imports U4 | typecheck fails for a short time | the shell of U4 is its first step; the joined check after the wave decides |

### Open questions
- Does a step over its limit end the run as `failure` and a job over its limit as `cancelled` (D13)? Checked in the live check with a small copy of the workflow and a limit of 1 minute, or left as it is: both statuses are handled. Decides: main session.
- Is the branch rule on `main` kept after the lesson? Decides: the user.
- The main database `devdigest` needs the migrations of SPEC-08 and this feature after the merge. It is not touched by this plan; the user agrees first.

### Sources read
**Opened:** `specs/SPEC-09-export-to-ci.md`; `specs/SPEC-08-multi-agent-review.md` (boundaries); root, `server/`, `client/`, `agent-runner/`, `reviewer-core/`, `e2e/` `AGENTS.md`; `INSIGHTS.md` of `server/`, `client/`, `agent-runner/`; `agent-runner/README.md`, `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/*.ts` without `errors.ts` and `diff.test.ts`; `.github/workflows/agent-runner.yml`; `reviewer-core/src/review/run.ts`, `src/output/to-review.ts`; in `server/`: `package.json`, `drizzle.config.ts`, `src/app.ts`, `src/db/migrate.ts`, `src/db/schema/{ci,runs,repos}.ts`, `src/vendor/shared/adapters.ts`, `contracts/{eval-ci,findings,trace}.ts`, `src/adapters/github/octokit.ts`, `src/adapters/mocks.ts`, `src/adapters/depgraph/index.ts`, `src/platform/{container,config,errors,resilience,single-flight}.ts`, `src/modules/index.ts`, `src/modules/agents/{service,repository,helpers}.ts`, `src/modules/agent-performance/*.ts` without `constants.ts`, `src/modules/repos/{service,repository,helpers}.ts`, `src/modules/reviews/run-executor.ts`, `src/modules/reviews/repository/run.repo.ts`, `src/modules/skills/zip.ts`, `test/helpers/pg.ts`, `test/agent-performance-domain.test.ts`; in `client/`: `messages/en/{ci,agents,shell,agentMetrics}.json`, `src/i18n/request.ts`, `src/lib/{api.ts,providers.tsx}`, `src/lib/hooks/{agents,agent-performance}.ts`, `src/vendor/ui/{nav.ts,nav.test.tsx,ExportWizardSteps.tsx,kit/Modal.tsx,kit/Drawer.tsx}`, `src/components/app-shell/helpers.ts` with its test, `ConfirmDialog.tsx`, `TraceBody.tsx`, `MetricsView.tsx`, the agent page, `AgentEditor`, `ConfigTab` and `StatsTab` with their tests, `SeverityChart`, `CategoriesCard`, `RunHistoryTable`, `RunDrawer`; `scripts/e2e.sh`; `e2e/specs/03-agents.flow.json`; `.agents/agents/{implementer-backend,doc-writer}.md`; `check-onion.mjs`; designs `ci-1`, `ci-3`, `ci-4`, `ci-5`; `my-learning/hw-07/decisions.md`.
**Searched only:** `observability.ts`, `openrouter.ts`, `settings.json`, uses of `agent_runs`, `ci_` tables and `ci_fail_on`.
**Web:** `api.github.com/repos/actions/{checkout,setup-node,upload-artifact}/tags` (commit ids of D17); a search about time limits of steps and jobs gave no official answer; `docs.github.com/en/rest/commits/commits` (limit of 300 files, D26).
**Reused from the caller, not checked again:** bundle size and the second chunk, highest migration number, the state of the runner PR.
