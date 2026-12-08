# pr-self-review

Self-review of every open change before a PR, with each project skill applied only to
the files it is about.

| File | Role |
|---|---|
| `SKILL.md` | the workflow the agent follows |
| `routing.json` | skill → file globs (+ optional content regex) and mechanical checks |
| `scripts/route-skills.mjs` | collects changes (since merge-base, staged, unstaged, untracked), builds the per-skill plan, runs checks, writes / verifies the stamp |
| `scripts/pre-pr-gate.sh` | Claude Code `PreToolUse` hook: blocks `gh pr create` without a pass stamp for HEAD |

## How it is triggered

- **Manually only:** `/pr-self-review` in Claude Code (`disable-model-invocation: true` —
  the model can't start it on its own); in Codex ask for "pr self-review".
- **Before a PR (Claude Code):** `.claude/settings.json` registers `pre-pr-gate.sh` on
  every Bash call. On `gh pr create` it runs `route-skills.mjs --verify`; without a
  `pass` stamp for the current HEAD the command is blocked (exit 2) and the agent is
  told to ask the user to run `/pr-self-review`. Codex has no such hook — the AGENTS.md rule covers it.

The stamp is `$(git rev-parse --git-path pr-self-review.json)` — inside `.git/`, so it is
never committed and is per worktree.

## Router usage

```bash
node .agents/skills/pr-self-review/scripts/route-skills.mjs            # markdown plan
node .agents/skills/pr-self-review/scripts/route-skills.mjs --checks   # + onion, shared-sync
node .agents/skills/pr-self-review/scripts/route-skills.mjs --json
node .agents/skills/pr-self-review/scripts/route-skills.mjs --base origin/main
node .agents/skills/pr-self-review/scripts/route-skills.mjs --stamp pass|fail
node .agents/skills/pr-self-review/scripts/route-skills.mjs --verify
```

On this machine use `~/.nvm/versions/node/v24.22.2/bin/node` (nvm shims break plain `node`).

## Bypassing the gate

Only the user decides: delete the hook entry in `.claude/settings.json`, or run
`gh pr create` themselves in a terminal (the hook only sees the agent's commands).
