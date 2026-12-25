#!/usr/bin/env bash
# PreToolUse hook (Edit|Write) for the spec-creator subagent, wired from the frontmatter of
# .agents/agents/spec-creator.md. The rules live in spec-write-guard.mjs. Fails closed (exit 2).
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Pick a real node binary (nvm lazy-load shims don't work in non-interactive shells).
NODE="$(ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -1)"
[ -x "$NODE" ] || NODE="$(command -v node)"
[ -x "$NODE" ] || { echo "spec-write-guard: node not found, blocking" >&2; exit 2; }
"$NODE" "$dir/spec-write-guard.mjs"
# Any failure of the guard itself (a crash exits 1, which Claude Code would let through) blocks.
[ $? -eq 0 ] || exit 2
