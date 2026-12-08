@AGENTS.md

<!-- Claude Code entry point. All project rules live in AGENTS.md (shared with Codex
     and other agents) — edit that file, not this one. Claude-only notes go below. -->

## Claude Code only
- Skills in `.claude/skills/` (symlink to `.agents/skills/`) are auto-discovered; invoke them as `/<name>`.
- Machine-local notes: `CLAUDE.local.md` imports `AGENTS.local.md`.
