# Export to CI: setup guide

You used the "Export to CI" wizard: it opened a pull request (or downloaded a zip) that makes a
DevDigest agent review every pull request in GitHub Actions. Do the steps below in the **target
repository**, the one you exported to.

## 1. Add the API key

In the target repository: Settings → Secrets and variables → Actions → New repository secret.
Name it `OPENROUTER_API_KEY`. An organization secret that the repository can use works too.

In a public repository, use a separate OpenRouter key with a small spending limit (see
[Known limits](#known-limits)). The studio never reads or sends the value of this secret.

## 2. Check the rights of the studio's GitHub token

The studio uses its own `GITHUB_TOKEN` (Settings UI or `server/.env`). For a fine-grained token,
give it these rights on the target repository:

| Permission | Access | Used for |
|---|---|---|
| Contents | Read and write | the commit on the branch `devdigest/ci` |
| Pull requests | Read and write | the export pull request |
| Workflows | Read and write | the workflow file |
| Actions | Read-only | reading runs and results |
| Secrets | Read-only, optional | only to show the secret as "ready" in the wizard; without it you see "can't check" |

## 3. Merge the export pull request

Read the files, then merge the pull request "Add DevDigest CI review". Its own check is green
with the message that the reviewer is "not installed on the base branch yet". No review runs and
no key is needed for this one. Reviews start with the pull requests after the merge.

## 4. Make the check required

1. On the CI tab of the agent, choose **Fail CI on**: which findings make the check red. If you
   change it, run [Update CI config](#update-an-installation); the repository keeps the old value
   until then. With "Never block" a finished review always passes.
2. In the target repository: Settings → Rules → Rulesets, add a rule for `main` (your default
   branch) that requires the status check `DevDigest review`.
3. **A person must look at every pull request that changes
   `.github/workflows/devdigest-review.yml` or `.devdigest/`.** GitHub runs the workflow from the
   pull request itself, so the required check cannot enforce this: a changed workflow can report
   green without a review.

## What the check does

**Green:**

- the review finished and no finding is at or above **Fail CI on**;
- the pull request changes only DevDigest's own files (`.devdigest/**` and the workflow), so
  there is nothing to review and no model call;
- the export pull request, before the reviewer is on the base branch.

**Red:** in every other case. The job log says why. The usual reasons:

| Situation | What to do |
|---|---|
| A finding is at or above **Fail CI on** | fix it and push |
| `OPENROUTER_API_KEY` is missing | add it (step 1) |
| The pull request comes from a fork or from Dependabot | GitHub gives it no Actions secrets, so the check fails; an owner has to decide about the merge |
| The pull request is too large: GitHub gives no diff over 20,000 lines or 300 files | split it, or let an owner merge it |
| The pull request was opened before the installation | update its branch from the base branch |
| The pull request got a new commit or base branch during the run | nothing: the run of the current state decides |
| The model or GitHub failed, or the job ran over its time limit (15 minutes) | run the job again |

**When it runs.** On the triggers you chose in the wizard, and always when the pull request is
edited: a changed title, description or base branch runs a new review, paid by your OpenRouter
key. A new run cancels the unfinished one of the same pull request.

**Earlier "Changes requested".** Every green run of the reviewer dismisses the earlier change
requests that DevDigest posted on this pull request. If a dismissal fails, the job shows a warning
and stays green: dismiss the old request by hand.

## Update an installation

The CI tab shows **Update available** when the agent or its skills differ from the last export.
A new build of the runner alone does not show it.

1. Build the runner in your DevDigest checkout. It needs the dependencies of both `agent-runner`
   and `reviewer-core`:

   ```bash
   (cd reviewer-core && npm install)
   cd agent-runner && npm install && npm run build
   ```

   You need this after every change of the runner, and before the first export.
2. Open the agent, tab CI, click **Update CI config**.
3. Go through the wizard. Manual edits that you made to the workflow before are not carried over.
4. Merge the pull request. If the export pull request is still open, the new commit is added to it.

## If you installed from a zip

Unpack it into the repository, keep the paths (the folders start with a dot), and open a pull
request. The check of this **first** pull request is red with "update the branch": the reviewer
is not on the base branch, and your branch is not named `devdigest/ci`. This is expected. Merge
it (before you make the check required, or as an owner).

## Known limits

- **The workflow comes from the pull request.** Someone with write access can change it in a pull
  request, make the check pass, or read the API key. The author of a fork pull request can also
  make the check pass this way, but gets no key. So changes of the workflow need a human review.
- A pull request that changes only DevDigest's own files is not reviewed by the agent, also when
  it weakens the gate.
- A completely deleted file is shown to the model, but a finding about it cannot block the merge,
  because findings must point to lines of the diff.
- A workflow edited by hand in the wizard can lose its protections, for example the run on
  `edited`. Only its YAML, its trigger kind (no `pull_request_target`) and its agent are checked.
- In a public repository anyone signed in to GitHub can download the result file of a run, with
  its cost and model.

One repository has one agent: exporting another one replaces it. CI reviews do not use project
documents, repo-intel context, PR intent or memory.

## How it works

```mermaid
sequenceDiagram
  participant S as Studio (client)
  participant A as API (server)
  participant G as GitHub
  participant J as Actions job

  S->>A: GET /agents/:id/ci-export
  A-->>S: files and fingerprint
  S->>A: POST /agents/:id/export-ci
  A->>G: one commit on devdigest/ci, open PR
  A-->>S: PR link (or a zip)
  G->>J: pull_request event
  J->>G: get .devdigest/ of the base commit, then the diff
  J->>G: post the review, upload devdigest-result.json
  S->>A: GET /ci-runs
  A->>G: list workflow runs, download results
  A-->>S: checked runs and installations
```

The findings stay in the GitHub review. The studio shows numbers on **CI Runs** and on the
agent's CI tab; it reads GitHub when you open them, every 60 seconds while they are visible, and
on **Refresh** (CI Runs page): at most the latest 50 runs of the last 30 days per repository.
Details: [`specs/SPEC-09-export-to-ci.md`](../specs/SPEC-09-export-to-ci.md).
