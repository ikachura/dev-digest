---
name: lethal-trifecta
description: "Flag a PR only when one flow combines all three: untrusted content reaching an LLM/agent, that agent's access to private data, and a way to exfiltrate it; name each leg with file:line."
type: security
---
# Lethal trifecta — evidence checklist

Use this together with the trifecta rules in your instructions. Only report
`kind: "lethal_trifecta"` when every leg below has a concrete file:line in the diff
(or in code the diff calls).

## Leg 1 — untrusted content reaches the model
PR titles/bodies/comments, issue text, fetched web pages, uploaded files, emails,
repository file contents, third-party API responses, tool outputs — passed into a
prompt, a system message, or an agent's context.

## Leg 2 — the same agent can read private data
Secrets/env, the database, internal APIs, other users' records, private repositories,
the local file system.

## Leg 3 — a way out
Tools that make HTTP requests, send email/messages, write to a public place (PR
comment, issue, gist), render markdown images/links with attacker-chosen URLs, or
return output an attacker can read.

## Evidence format
- Fill `trifecta_components` with the three legs, each with file:line.
- `evidence`: one sentence on how an attacker-controlled string would travel from leg 1
  to leg 3.

## Mitigations to suggest (pick what fits)
- Remove one leg: no outbound tools for agents that read untrusted content.
- Strip or quote untrusted content; never put it into the system prompt.
- Allow-list outbound domains; disable markdown image rendering of model output.
- Require human approval before any side-effecting tool call.

If any leg is missing or speculative, report a normal `kind: "finding"` (or nothing).
