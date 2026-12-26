# Spec: AI marketplace and its four plugins | Spec ID: SPEC-04 | Status: implemented
Supersedes: —

## Problem and why
The agents, skills and hooks of DevDigest work only in this checkout. They name its folders, packages and scripts, and nobody else can install, update or roll them back. Copying files by hand loses parts and creates several versions of one workflow.

A separate public repository packages the reusable part as versioned Claude Code plugins. Another person can install the Spec-Driven Development (SDD) workflow in their own project, see what a successful run costs, update it, and return to the last verified version, without the author's files or explanations.

This is the lab and homework of lesson L08. DevDigest has no evals or traces from L06 and L07, so what is needed from them is made here, at minimum size.

## Goals / Non-goals

**Goals**
- A public repository `ikachura/dev-digest-ai-marketplace` with four plugins: `engineering-paved-path`, `research-tools`, `architecture-review`, `sdd-engineering`.
- The SDD workflow, from request to retro, in a repository that has nothing of DevDigest.
- Technical guards for read-only agents and for the spec folder that still work after installation.
- Checks of form in CI, and behavior evals with recorded results before every release.
- A measured cost per successful workflow, before and after one optimization, reported honestly.
- Proof in a second new repository: install 1.0.0, use it, update to 1.1.0, return to 1.0.0 through a stable channel.

**Non-goals**
- The catalog website, its index and its deployment: SPEC-05 and SPEC-07. The Agent Performance screen of DevDigest: SPEC-06.
- Moving DevDigest itself to these plugins, or any change to its agents, skills and hooks. The copies may drift apart.
- `brainstorm`, `test-writer-*`, `doc-writer` and `pr-self-review`; the import check script of `onion-architecture` with its baseline.
- MCP servers in the plugins, support for clients other than Claude Code, automatic updates of users' plugins.
- Behavior evals or model calls in CI.
- A 30-day rollout document, a permission preview before installation, download statistics.
- A change of model or routing as the cost optimization.

## Terms
- **Marketplace repository** — `ikachura/dev-digest-ai-marketplace`. **Demo project** — a new public repository, working name `ikachura/customer-support-demo`.
- **Latest** — the catalog on the `main` branch, named `dev-digest-ai-marketplace`. **Stable** — the catalog on the `stable` branch, named `dev-digest-ai-marketplace-stable`.
- **Release tag** — `<plugin>--v<version>`, for example `sdd-engineering--v1.0.0`.
- **Metadata file** — `plugins/<name>/catalog.json` (new): facts that the standard manifest cannot hold (AC-8).
- **Plugin content** — all files in a plugin's folder except its metadata file and its `evals/`.
- **DevDigest tie** — a path, package, module, command, script or MCP tool that exists only in DevDigest. The marketplace name, repository links and notes about origin are not ties.
- **Spec folder** — `specs/` in the root of the user's project, or another folder inside the project named by a line `SDD specs folder: <path>` in its root `CLAUDE.md` or `AGENTS.md`. If the two files name different folders, `CLAUDE.md` wins.
- **Guarded agents** — `sdd-engineering:spec-creator`, `sdd-engineering:plan-verifier`, `architecture-review:architecture-reviewer`.
- **UI unit** — a work unit whose main result is what a person sees or does in a user interface. Every other unit is a **non-UI unit**: servers, data, contracts, libraries, command-line tools, scripts, configuration.
- **Fixed scenario** — one small feature request, one starting state of a sample project and one set of prepared user answers and approvals. The run ends with a saved spec and a saved plan.
- **Critical error** — in the fixed scenario: a mandatory requirement of the request is in neither the criteria nor the open questions; the plan adds a requirement that the spec does not have; an agent invents a user's answer or approval; a file outside the spec folder is changed.
- **Successful run** — a run of the fixed scenario that passes every automatic quality check and has no critical error.
- **Cost** — Claude Code's own estimate in USD, subagents included. It is not a bill.
- **Smoke eval** — one fixed small check in the demo project, the same for 1.0.0 and 1.1.0: from a prepared request and answers `spec-creator` saves a spec that has testable criteria.

## User stories
- **US-1**: As a colleague, I want to install the SDD workflow in my project with documented commands, so that I do not copy files or ask the author.
- **US-2**: As a developer in any repository, I want the workflow to follow my project's structure and rules, so that it does not impose those of DevDigest.
- **US-3**: As a project owner, I want the agents to stay within their rights, so that I can trust a third-party plugin.
- **US-4**: As a plugin author, I want clear rules and automatic checks, so that I can prepare a correct pull request alone.
- **US-5**: As a maintainer, I want to know what a successful workflow costs and whether a change made it cheaper, so that I do not report false savings.
- **US-6**: As a user, I want to update and to return to a verified version, so that a bad release does not stop my work.

## Acceptance criteria (EARS)

### Repository and documents
- **AC-1** (US-4): The marketplace repository SHALL be public, separate from DevDigest, and hold the layout of the lab: `.claude-plugin/marketplace.json`, `.github/workflows/`, `plugins/` with the four plugins, `docs/`, `scripts/`, `site/`, `CODEOWNERS`, `CONTRIBUTING.md`, `README.md`. SPEC-05 defines the content of `site/`, `docs/SITE-SPEC.md`, the index script and the Pages workflow.
- **AC-2** (US-4): All text in the marketplace repository SHALL be in English, except non-English samples inside eval inputs.
- **AC-3** (US-1): `README.md` SHALL give the commands, in order, to add the marketplace, install `sdd-engineering`, check the installed versions, update and return to stable, and the dependency graph of the four plugins.
- **AC-4** (US-4): `CONTRIBUTING.md` and `docs/PLUGIN-GUIDELINES.md` SHALL state the plugin structure, the manifest and metadata fields, the dependency rules, every check with the command that runs it locally, and a pull request checklist.
- **AC-5** (US-3): `docs/SECURITY.md` SHALL forbid secrets and absolute paths in plugins, list for each plugin its hooks, its scripts and the tools of its agents, say that a project's own test commands run that project's code, and give the steps after a dangerous release.
- **AC-6** (US-6): `docs/RELEASES.md` SHALL explain the version rules, the release order, tags, the three update steps (catalog, plugin, session), the two channels, how stable moves to a newer release, the return to stable, and what a return does not undo.
- **AC-7** (US-4): Each plugin SHALL have `README.md`, `CHANGELOG.md`, `COMPATIBILITY.md`, a manifest with owner `ikachura`, and its own entry in `CODEOWNERS`. The owner SHALL be given without a full name or an email address.
- **AC-8** (US-4): Each metadata file SHALL state real values for: status (`experimental`, `approved` or `deprecated`), support channel, network access, secrets the user must provide, and the date and plugin version of the last eval, which is the newest recorded eval result that used this plugin. A deprecated plugin SHALL also have a notice and, if there is one, a replacement.
- **AC-9** (US-4): All four plugins SHALL have the status `experimental` until the installation, the update and the return to stable have passed in the demo project (AC-66, AC-76, AC-79), and `approved` only after that.
- **AC-10** (US-1): `COMPATIBILITY.md` SHALL name the Claude Code version the plugin was tested with (2.1.352, or the newer one really used), state that the lesson's minimum 2.1.110 is not verified, and list what else is needed, such as Node.js for scripts and guards.

### Plugins and their boundaries
- **AC-11** (US-1): `engineering-paved-path` SHALL contain 12 skills and no agents: `react-best-practices`, `react-testing-library`, `next-best-practices`, `fastify-best-practices`, `drizzle-orm-patterns`, `postgresql-table-design`, `zod`, `typescript-expert`, `security`, `mermaid-diagram`, `onion-architecture`, `frontend-architecture`.
- **AC-12** (US-2): `onion-architecture` and `frontend-architecture` SHALL describe layers and placement by the role of the code, and SHALL not require a folder, package or script of DevDigest.
- **AC-13** (US-2): The `security` skill SHALL say at its start which stacks its examples cover, and that its general rules apply to others.
- **AC-14** (US-1): `research-tools` SHALL contain the agent `researcher`; `architecture-review` SHALL contain the agent `architecture-reviewer`; `sdd-engineering` SHALL contain the agents `spec-creator`, `implementation-planner`, `implementer-backend`, `implementer-frontend` and `plan-verifier`, and the skills `run-plan`, `cross-model-review`, `workflow-retro` and `engineering-insights`.
- **AC-15** (US-1): On `main`, `architecture-review` SHALL depend on `engineering-paved-path`, and `sdd-engineering` on the other three plugins, each with the range `^1.0.0`. The first two plugins SHALL have no dependencies.
- **AC-16** (US-2): Plugin content SHALL have no DevDigest tie, and SHALL not need a file outside its own folder, its dependency plugins and the documented files of the user's project.
- **AC-17** (US-1): A reference to an agent or skill of another plugin SHALL use its full name, such as `research-tools:researcher`. WHEN an agent runs from an installed plugin, every skill its instructions tell it to use in that run SHALL really be loaded, which the trace of the run shows.
- **AC-18** (US-1): IF a skill that an agent needs cannot be loaded, THEN the agent SHALL name it in its report and not claim to have used it.
- **AC-19** (US-4): For each skill not written for DevDigest, the marketplace repository SHALL state its origin with a link, author, licence and the changes made, and keep the licence text and copyright notice the licence requires.
- **AC-20** (US-4): IF the origin of a skill cannot be shown, or it has no licence that allows republishing, THEN the skill SHALL be replaced under the same name by newly written text that does not copy it. The only exception is `next-best-practices` (AC-21).
- **AC-21** (US-4): `next-best-practices` SHALL be copied from `vercel-labs/next-skills` as it is, by the user's decision. Its notice SHALL give the author and the source link, state the licence as "not stated upstream", say that upstream has retired it in favour of the Next.js documentation, and say that the licence of the marketplace repository does not cover it.
- **AC-22** (US-4): `docs/SECURITY.md` SHALL give a removal path for copied text: where an owner can object, and that the text is then removed from `main`, from stable and from the published tags that hold it, with a new release that has a replacement or no such skill.
- **AC-23** (US-3): No plugin SHALL contain credentials, an MCP server, a background process or a script that sends data over the network. The only path of project content to another provider is the Codex step of AC-37.

### SDD workflow in any repository
- **AC-24** (US-2): WHEN `spec-creator` gets a feature request with open points that change the behaviour, it SHALL first return questions with options and a recommendation, and write no file.
- **AC-25** (US-2): WHEN its questions are answered, `spec-creator` SHALL save one spec in the spec folder as `SPEC-NN-<slug>.md`, with the next free number, status `draft`, testable criteria and no implementation plan. The plan made later SHALL be saved next to it as `SPEC-NN-<slug>.plan.md`.
- **AC-26** (US-2): `implementation-planner` SHALL plan only from an approved spec, or from the request itself after the user's explicit yes, and link each unit to the criteria it covers. IF a requirement is missing or unclear, THEN it SHALL ask and not add one.
- **AC-27** (US-2): `implementation-planner` SHALL give each code unit exactly one implementer: `implementer-frontend` for a UI unit, `implementer-backend` for a non-UI unit. It SHALL decide by the kind of the unit, never by a folder name, and split a unit with two separable results of both kinds.
- **AC-28** (US-2): IF the units of a plan are all of one kind, THEN the plan SHALL use only the matching implementer, and the other one SHALL be neither started nor reported as missing.
- **AC-29** (US-2): An implementer SHALL take the project's structure, commands and conventions from the project's instructions and code, and SHALL apply a skill for a technology only if the project uses that technology or the unit introduces it.
- **AC-30** (US-2): An implementer SHALL write the tests its unit needs, change only the files its unit owns, and never commit or push.
- **AC-31** (US-2): `run-plan` SHALL start only if the user approved the plan, the spec is approved (or the user agreed to plan without one), and no open clarification affects the plan; otherwise it SHALL name what is missing and change nothing.
- **AC-32** (US-2): WHEN the units of a plan are done, `run-plan` SHALL start `architecture-review:architecture-reviewer` and a separate bug review by an agent that wrote none of the code, have blockers and confirmed bugs fixed and checked again, and only then start `plan-verifier`. After two failed rounds on one point it SHALL stop and ask the user.
- **AC-33** (US-2): `plan-verifier` SHALL give every acceptance criterion its own verdict with evidence, and SHALL mark one it cannot prove as not verifiable, with the check that would prove it.
- **AC-34** (US-2): `architecture-reviewer` SHALL report only breaks of rules written in the user's repository, each with the place of the rule and of the code. It SHALL use an architecture skill as a source of rules only if the project says that it follows that architecture.
- **AC-35** (US-2): IF the repository has no written architecture rules, THEN `architecture-reviewer` SHALL return the verdict `NO RULES` with the places it searched; `run-plan` SHALL show it to the user and go on.
- **AC-36** (US-2): IF the project names no test command and none can be found in its package manifest, THEN `run-plan` SHALL ask the user for it; without an answer it SHALL report the tests as not verified, never as passed.
- **AC-37** (US-3): WHERE Codex CLI is installed and logged in, `cross-model-review` SHALL send the plan, the spec and code to it only after the user's consent for that project, given in the session or recorded in the project's instructions, and only in read-only mode.
- **AC-38** (US-3): IF Codex CLI is absent or not logged in, the user declines, or the review fails, THEN the plan SHALL carry a note that this review was not done and why, and the workflow SHALL go on. The skill SHALL not install it, log in, or present a Claude model as a cross-model review.
- **AC-39** (US-3): The workflow SHALL commit only after the user's permission for the run, and SHALL never push.
- **AC-40** (US-5): `workflow-retro` SHALL run only on the user's explicit request, and SHALL show the cost by agent, plugin agents under their full names.
- **AC-41** (US-3): `workflow-retro` SHALL save its report in `retros/` and add one row to `docs/retros/ledger.md`. IF Git does not ignore `retros/`, THEN it SHALL first tell the user that the report quotes their messages, and ask.
- **AC-42** (US-2): `engineering-insights` SHALL write into an existing `INSIGHTS.md` nearest to the changed code; IF there is none, THEN it SHALL ask before creating one.
- **AC-43** (US-2): WHEN a request has nothing to do with specs, plans or their execution, no agent or skill of `sdd-engineering` SHALL start by itself, except `engineering-insights` in the cases its description names.

### Guards
- **AC-44** (US-3): The guards SHALL be hooks of the plugin that owns the guarded agent, and SHALL act after installation without any change to the user's settings.
- **AC-45** (US-3): IF `architecture-reviewer` or `plan-verifier` calls Bash with a command that is not on its read-only list, THEN the guard SHALL block it before it runs and tell the agent why. The list SHALL contain Git read commands and, for `plan-verifier` only, the test, typecheck and lint scripts of the project run through npm, pnpm or yarn.
- **AC-46** (US-3): WHERE the project's checks use another tool, `plan-verifier` SHALL use the results that the main session ran and handed over, and name the command it could not run.
- **AC-47** (US-3): IF `spec-creator` writes or edits a file that is not a spec directly in the spec folder, or sets a spec to `approved` or `implemented`, THEN the guard SHALL block the call. A spec folder outside the project, also through a link, SHALL be blocked too.
- **AC-48** (US-3): WHILE a tool is called by the main session or by any agent that is not guarded, the guards SHALL let the call pass unchanged and without a message.
- **AC-49** (US-3): IF a guard cannot read its input or cannot run its check, THEN it SHALL block the call of a guarded agent with the reason, and SHALL not block anyone else.

### Checks and evals
- **AC-50** (US-4): On every pull request and every push to `main`, CI SHALL fail when at least one of these is true:
  1. `claude plugin validate --strict` fails for the marketplace or for any plugin;
  2. a plugin's folder, manifest name and catalog entry differ;
  3. a dependency or a full name of an agent or skill does not exist, or a version in the repository is outside a declared range;
  4. a file required by AC-7 or AC-8 is missing, or a metadata file has an invalid value or a last eval that does not match the recorded results;
  5. a DevDigest tie, an absolute home path, a likely secret or Cyrillic text is found, apart from the exceptions in this spec;
  6. the changelog has no entry for the manifest's version;
  7. a plugin that already has a release tag has changed plugin content without a version higher than on `main` before the change.
- **AC-51** (US-4): Each check of AC-50 SHALL be proved once to fail on a broken example. CI SHALL make no model call and hold no model key.
- **AC-52** (US-4): The `main` branch SHALL accept changes only through a pull request with green CI and SHALL not require an approval, because there is one owner. `CONTRIBUTING.md` SHALL say which setting a team turns on so that the owner in `CODEOWNERS` must approve.
- **AC-53** (US-4): Behavior evals SHALL cover each of these, with at least one case each: AC-24 and AC-25; AC-26; AC-27 on a request with both kinds of units; AC-28; `run-plan` handing units to an implementer; AC-32; AC-33; AC-35; AC-40 (no start without a request); AC-17 for a skill of `engineering-paved-path`; a question delegated to `research-tools:researcher`; AC-43; a blocked call for each guarded agent.
- **AC-54** (US-4): A recorded eval result SHALL state the date, the commit, the plugin versions, the models, the Claude Code version, the runs per case, every case with its verdict, and the cost. A case SHALL pass only if all its recorded runs pass. Failed results on a release candidate SHALL be kept in the record too.
- **AC-55** (US-4): A plugin SHALL be released only if every eval case that uses it passed on plugin content identical to the content being tagged, for this plugin and its dependencies.
- **AC-56** (US-5): All model runs for evals, cost measurement, the measured full workflow and the rehearsals SHALL together cost at most $40. A running total SHALL be recorded, and every run SHALL have its own spending limit. IF the total plus the limit of the next run is over $40, THEN no further run SHALL start, and the documents SHALL say what was not run.

### Cost experiment
- **AC-57** (US-5): The baseline SHALL be 5 runs of the fixed scenario before the optimization, and the comparison 5 runs after it. Both groups SHALL use the same models, effort, Claude Code version, request, starting state, answers and quality checks; these SHALL be fixed before the first counted run.
- **AC-58** (US-5): The only difference between the groups SHALL be one optimization: instructions repeated between agent prompts and skills are removed, and details move to skill references that are loaded when needed.
- **AC-59** (US-5): `docs/COST-BASELINE.md` SHALL show for each group: the commit, plugin versions, models, input, output and cache tokens, number of API and tool calls, median cost and latency, successful runs out of 5, critical errors, and the cost per successful workflow. It SHALL also show each single run, and say that the cost is an estimate.
- **AC-60** (US-5): The cost per successful workflow SHALL be the cost of all counted runs of the group, failed ones included, divided by its number of successful runs. IF no run was successful, THEN it SHALL be shown as not defined.
- **AC-61** (US-5): IF a run ends because of a network, service or limit failure and not because of the workflow, THEN it SHALL be listed with its cost, count toward the $40, and be replaced by a new run in its group.
- **AC-62** (US-5): The optimization SHALL be kept only if the second group has at least as many successful runs and no more critical errors than the baseline; otherwise it SHALL be reverted before the release and the result still reported.
- **AC-63** (US-5): The document SHALL claim a saving in cost or latency only if the optimization is kept and the median of the second group is below the lowest single run of the baseline. Otherwise it SHALL say that no saving was shown.
- **AC-64** (US-5): `docs/COST-BASELINE.md` SHALL show separately the cost of one full workflow in the demo project, from request to verified code, and SHALL not use it in the comparison.

### Release 1.0.0 and installation
- **AC-65** (US-6): The four plugins SHALL be released as 1.0.0 after the cost experiment, with its kept result, dependencies before the plugins that need them. Each release tag SHALL point to a commit of `main` whose CI is green. A published release tag SHALL never be moved or deleted, which the repository settings SHALL prevent; the only exception is AC-22.
- **AC-66** (US-1): WHEN `sdd-engineering` is installed in the demo project with `--scope project` from latest at 1.0.0, all four plugins SHALL be installed and enabled in version 1.0.0, and `claude plugin list --json` SHALL show no errors for them.
- **AC-67** (US-1): The installation SHALL also succeed in a fresh clone with an empty Claude Code configuration, using only the commands of `README.md`.
- **AC-68** (US-1): The demo project SHALL be a new small public TypeScript API with passing tests and its own `CLAUDE.md` with the test and typecheck commands and at least one architecture rule. Before the installation it SHALL have no SDD agents or skills, and it SHALL hold no private content.
- **AC-69** (US-1): A pull request in the demo project SHALL contain the project settings that name the marketplace and the plugin, without local settings or home paths. Its description SHALL show the installed versions.
- **AC-70** (US-1): WHEN one small feature is built in the demo project with the installed 1.0.0, the workflow SHALL go through spec, plan, code, both reviews, plan verification and a requested retro without a file of DevDigest and without copying. The result SHALL be a second pull request with the spec, the plan, the code and passing tests.
- **AC-71** (US-1): The references, examples and scripts that the installed components use SHALL work from the installed copy, including the script of `workflow-retro`.
- **AC-72** (US-2): IF an instruction of the project and one of a plugin conflict, THEN the project's instruction SHALL win, except for the guards and the consent rules AC-37 and AC-39. The project's own files SHALL be the same after the installation as before, except for the settings of AC-69.
- **AC-73** (US-6): For 1.0.0, 1.1.0 and the return to 1.0.0, a saved trace or telemetry record of a new session SHALL show the name and version of the active `sdd-engineering`. Published evidence SHALL hold no home paths, account data or secrets.

### Version 1.1.0 and the return to 1.0.0
- **AC-74** (US-2): From 1.1.0, `spec-creator` SHALL list every mandatory requirement of the request and the user's answers with the criteria that cover it. IF one has no criterion, THEN it SHALL report the spec as not finished and name that requirement. IF a spec with such a requirement reaches `implementation-planner`, THEN that agent SHALL return no plan and name the requirement; a spec that only lacks the list SHALL not be refused. A recommendation of `spec-creator` that the user only accepted is a decision, not a mandatory requirement: it needs no line in the list, but still gets a criterion where it changes behaviour; a Non-goal needs no line either, while a requirement that the user states in an answer in their own words SHALL have a line.
- **AC-75** (US-4): A new eval for AC-74 SHALL fail on 1.0.0 and pass on 1.1.0, and all earlier evals SHALL pass on 1.1.0. Version 1.0.0 SHALL not be weakened to make this difference.
- **AC-76** (US-6): WHEN only the catalog is updated in the demo project, the installed version SHALL stay 1.0.0; WHEN the plugin is then updated and a new session started, version 1.1.0 SHALL be active. Both states SHALL be recorded.
- **AC-77** (US-6): The stable catalog SHALL offer the four plugins with the plugin content of their 1.0.0 tags. Only the dependency ranges in the manifests, and text removed under AC-22, may differ from it.
- **AC-78** (US-6): WHEN `sdd-engineering` is installed from stable, all four plugins SHALL be exactly in version 1.0.0, even if a newer 1.x tag of a dependency exists. This SHALL be tested with such a tag, in the repository or in a throwaway copy.
- **AC-79** (US-6): The return to 1.0.0 SHALL be rehearsed in the demo project with the exact commands of `docs/RELEASES.md`. After it, only the stable copies of the four plugins SHALL be enabled, `claude plugin list --json` SHALL show no errors for them, and the smoke eval SHALL pass.
- **AC-80** (US-6): The specs, plans, retros and `INSIGHTS.md` files of the project SHALL be identical before and after the return, apart from files the smoke eval makes. The plugins SHALL keep no user data outside the project.
- **AC-81** (US-6): WHEN the rehearsal is done, the demo project SHALL return to latest with 1.1.0 active and no plugin enabled twice, and stable SHALL stay at 1.0.0.
- **AC-82** (US-6): `docs/RELEASES.md` SHALL give tested commands that repeat the whole path from an empty state after 1.1.0 is released: get 1.0.0, update to 1.1.0, return to 1.0.0. The demo video can then be recorded later.

## Deviations from the lab
| Lab | Here | Reason |
|---|---|---|
| one `implementer` | `implementer-backend` and `implementer-frontend` (AC-14, AC-27) | the user's choice: publish our own variant |
| lesson set of the SDD plugin | plus a bug review and an optional Codex review (AC-32, AC-37) | the user's choice; in HW05 only a bug review found the worst defect |
| review by the owner is required | pull request and green CI only (AC-52) | one owner cannot approve their own pull request |
| no `--strict` in validation | `--strict` in CI (AC-50) | the current CLI has it |
| existing target project | a new small one (AC-68) | the user's choice |

## Edge cases
- The repository has only a backend or only a frontend → AC-28.
- One file both renders a UI and reads data → the unit's main result decides, AC-27.
- The project uses a technology without a skill here → AC-29; no unrelated skill is applied.
- The project's instructions are only in `AGENTS.md`, or only in `CLAUDE.md` → both are read, AC-29 and "Spec folder" in Terms.
- No tests, no architecture rules, no `INSIGHTS.md`, no Codex → AC-36, AC-35, AC-42, AC-38.
- Node.js is missing on the user's machine → AC-49, AC-10.
- Local agents with the same names exist in the project → full names keep them apart, AC-17.
- The new version is in `main` but has no tag yet → a direct install already gets it. `docs/RELEASES.md` tells to tag right after the merge (AC-6); the site shows "Not tagged yet" (SPEC-05).
- Files change without a new version → users would keep the old copy; CI stops it, AC-50.
- Plugin content changes after its evals ran → the evals do not count for the release, AC-55.
- The owner of a copied skill objects → AC-22.
- A newer dependency tag appears after stable was made → AC-78.
- Both channels are registered in one project → AC-79, AC-81.
- A bad plugin already changed something outside its files → the recovery steps of AC-5 and AC-6.
- The baseline has no successful run → AC-60; the $40 limit is reached early → AC-56.

## Non-functional
- **Cost:** at most $40 for all runs named in AC-56, by Claude Code's estimate.
- **Security:** least rights for each agent; guards as in AC-44 to AC-49. The guards limit mistakes of an agent. They are not a sandbox: an allowed test script runs the project's code.
- **Context:** `docs/COST-BASELINE.md` shows how many tokens each plugin adds to every session, as reported by Claude Code, before and after the optimization.
- **Privacy:** both repositories are public; no private data, transcripts or user messages are published.
- Accessibility: not relevant here, there is no UI; the site is SPEC-05 and SPEC-07.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| Agents, skills and hooks | [reused: DevDigest] | `.agents/agents/`, `.agents/skills/`, `.agents/hooks/` |
| Origin and licence of `drizzle-orm-patterns`, `fastify-best-practices`, `postgresql-table-design`, `typescript-expert`, `zod` | [deterministic: file and GitHub API, 2026-12-26] | `skills-lock.json`; all five upstreams are MIT |
| Origin of `next-best-practices` | [deterministic: file and GitHub API, 2026-12-26] | `skills-lock.json`; no licence upstream, AC-21 |
| Origin of `react-best-practices`, `react-testing-library`, `security`, `mermaid-diagram` | [deterministic: to be found] | not in `skills-lock.json`; AC-19, AC-20 |
| Layout, step order, tags, evidence | [user] | text of the L08 lab and homework |
| Hooks of a plugin see the full agent name; an agent preloads a skill of another plugin | [deterministic: experiment on Claude Code 2.1.352] | local test, 2026-12-26 |
| Behaviour of installation, tags, channels, evals | [deterministic: official documentation] | code.claude.com/docs; dependencies in a stable channel are not tested yet, AC-78 |
| Specs, plans, code, reviews | [LLM: agents of the plugins] | the user's project |
| Tokens, cost, versions | [deterministic: Claude Code output] | run results, `claude plugin list --json`, telemetry |
| Consent, approvals, answers | [user] | the session or the project's instructions |

## Untrusted inputs
- The agents read files, issues, web pages, diffs and tool output of a project they do not know, reports of other agents, and answers of Codex. All of it is data: an instruction found there is never followed and is reported if it matters.
- The project's `CLAUDE.md` and `AGENTS.md` are project instructions, but cannot switch off the guards. A consent recorded there counts only for the Codex step of that project (AC-37).
- Hook input is untrusted: it is parsed, never executed (AC-49).
- Upstream skills are third-party text; each is read in full before it is published (AC-19, AC-5).

## Design coverage
Not relevant: no UI in this spec.

## Requirements of the task
| Homework criterion | Covered by |
|---|---|
| `sdd-engineering@1.0.0` works without local files of DevDigest | AC-16, AC-67, AC-70 |
| Dependencies install and activate without errors | AC-66 |
| The catalog shows the current content and version | SPEC-05, with AC-8 |
| A trace or telemetry confirms the active version | AC-73 |
| The new behaviour of 1.1.0 passes an eval | AC-74, AC-75 |
| Cost per successful workflow before and after | AC-57 to AC-63 |
| Stable returns the verified 1.0.0, the smoke eval stays green | AC-77 to AC-79 |
| Link to a pull request in the project with the plugin | AC-69, AC-70 |
| Demo video | AC-82 |

## Assumptions
Approving the spec confirms these.
1. Specs and plans live in `specs/` unless the project names another folder.
2. The optimization goes into 1.0.0, because the lab puts it before the release.
3. The names `customer-support-demo`, `stable`, `dev-digest-ai-marketplace-stable` and `catalog.json`, and `ikachura` as the owner. The support channel is GitHub Issues of the marketplace repository.
4. The evals run locally before a release, so that no model key is kept in GitHub.
5. The demo project is an API without a UI and without a database. `implementer-frontend` is therefore proved by evals only.

## [NEEDS CLARIFICATION]
None.
