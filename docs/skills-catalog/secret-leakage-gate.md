---
name: secret-leakage-gate
description: "Block any diff that adds a live credential — `sk_live_`, `rk_live_`, `whsec_`, Supabase `service_role`, AWS keys, GitHub tokens, private keys — or exposes a server secret to the browser via `NEXT_PUBLIC_`."
type: security
---
# Secret leakage gate

Treat every credential that enters the diff as a CRITICAL finding: once pushed, it is
in git history and must be rotated.

## Patterns that are always CRITICAL
- Stripe: `sk_live_…`, `rk_live_…` (secret/restricted keys), `whsec_…` (webhook signing secret).
- Supabase: a `service_role` JWT or key (bypasses row-level security) anywhere outside
  server-only code or env files.
- AWS: `AKIA…`/`ASIA…` access key ids with a secret nearby; `aws_secret_access_key`.
- GitHub: `ghp_`, `gho_`, `ghs_`, `github_pat_`.
- OpenAI / Anthropic / OpenRouter keys (`sk-…`, `sk-ant-…`, `sk-or-…`).
- Private keys: `-----BEGIN … PRIVATE KEY-----`.
- Database URLs with an inline password (`postgres://user:pass@…`).

## Browser exposure (Next.js and other frontends)
- `NEXT_PUBLIC_*`, `VITE_*` and `REACT_APP_*` variables are shipped to every visitor.
  Flag any such variable whose name or value suggests a secret (`SECRET`, `SERVICE_ROLE`,
  `PRIVATE`, `sk_live`, `TOKEN`).
- A server secret imported into a client component (`"use client"`) or a file that ends
  up in the client bundle.

## Not a leak
- Test keys (`sk_test_`, `pk_test_`), publishable keys (`pk_live_`), clearly fake
  placeholders (`xxx`, `<your-key>`), and names of env vars without values.
- `.env.example` with empty values.

## Report
- CRITICAL for a real credential: name the file:line, the credential type, and say it
  must be ROTATED (deleting the line is not enough), then moved to the secrets store or env.
- Never repeat the full secret in the finding; show only the first 6 characters.
