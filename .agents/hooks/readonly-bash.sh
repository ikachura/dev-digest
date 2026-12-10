#!/usr/bin/env bash
# PreToolUse hook (Bash) for read-only subagents. Usage: readonly-bash.sh <arch|verify>
# Wired from the frontmatter of .agents/agents/architecture-reviewer.md (arch) and
# plan-verifier.md (verify). The rules live in readonly-bash.mjs. Fails closed (exit 2).
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Pick a real node binary (nvm lazy-load shims don't work in non-interactive shells).
NODE="$(ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -1)"
[ -x "$NODE" ] || NODE="$(command -v node)"
[ -x "$NODE" ] || { echo "readonly-bash: node not found, blocking" >&2; exit 2; }
exec "$NODE" "$dir/readonly-bash.mjs" "${1:-}"
