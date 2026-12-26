#!/usr/bin/env bash
# PreToolUse hook (Bash) of Claude Code: an agent cannot `git push` while the tests of the changed
# packages fail. Wired in .claude/settings.json; the rules live in pre-push-gate.mjs.
# This part only decides whether to start them: a command without both words `git` and `push` leaves
# here at once, without Node, git or tests. Exit 2 = block; stderr is shown to the agent.
input="$(cat)"

# The text of tool_input.command. No match, or more than one, is a doubt: then the whole input counts.
field='"command"[[:space:]]*:[[:space:]]*"(([^"\\]|\\.)*)"'
text="$input"
if [[ $input =~ $field ]]; then
  found="${BASH_REMATCH[1]}"
  rest="${input#*"${BASH_REMATCH[0]}"}"
  [[ $rest =~ $field ]] || text="$found"
fi
# JSON escapes of white space would glue words together: \npush is not a word.
text="${text//\\n/ }"; text="${text//\\t/ }"; text="${text//\\r/ }"
edge='[^[:alnum:]_]'
[[ " $text " =~ ${edge}git${edge} && " $text " =~ ${edge}push${edge} ]] || exit 0

dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Pick a real node binary (nvm lazy-load shims don't work in non-interactive shells).
NODE="$(ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -1)"
[ -x "$NODE" ] || NODE="$(command -v node)"
[ -x "$NODE" ] || { echo "pre-push-gate: node not found, the push is blocked" >&2; exit 2; }
printf '%s' "$input" | "$NODE" "$dir/pre-push-gate.mjs"
# Any failure of the gate itself (a crash exits 1, which Claude Code would let through) blocks.
[ $? -eq 0 ] || exit 2
