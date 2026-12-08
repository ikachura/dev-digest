#!/usr/bin/env bash
# Claude Code PreToolUse hook (Bash): blocks `gh pr create` until the pr-self-review skill
# recorded a "pass" for the current HEAD. Any other command passes through untouched.
# Exit 2 = block; stderr is shown to the agent so it knows to run /pr-self-review first.
input="$(cat)"
# Cheap pre-filter so ordinary commands don't start node; the precise check is in --hook.
case "$input" in *"pr create"*) ;; *) exit 0 ;; esac

cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 0
# Pick a real node binary (nvm lazy-load shims don't work in non-interactive shells).
NODE="$(ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -1)"
[ -x "$NODE" ] || NODE="$(command -v node)"
[ -x "$NODE" ] || { echo "pre-pr-gate: node not found, cannot verify self-review" >&2; exit 2; }

printf '%s' "$input" | "$NODE" .agents/skills/pr-self-review/scripts/route-skills.mjs --hook
