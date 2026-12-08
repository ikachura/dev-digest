---
name: phantom-api-gate
description: "Flag imports, functions, methods and config options the diff uses but that don't exist in the codebase or the named package version — typical for AI-written code; verify against the repo context before reporting."
type: security
---
# Phantom API gate

AI-assisted code often calls functions, imports modules or passes options that do not
exist. They compile in the author's head and fail at runtime — or worse, a hallucinated
package name gets registered by an attacker (slopsquatting).

## Flag
- An import from a local path that is not in the diff and not in the repo map / caller
  context provided to you.
- A method or option on a well-known library that does not exist in its documented API
  (for example `prisma.user.findOneOrFail`, `fs.readFileAsync`, an unknown Fastify
  route option).
- A new dependency in `package.json` whose name looks like a typo of or variation on a
  popular package, or that you don't recognize at all — WARNING: verify it on the registry.
- Environment variables or config keys read by the code but never defined in config
  files or `.env.example` within the diff.

## Before reporting
- Check the repo map and callers context in the prompt: if the symbol exists there,
  do not report.
- If you can't see enough of the repo to be sure, say "could not verify" and use
  SUGGESTION, never CRITICAL.

## Report
- Name the symbol, where it is used (file:line), and why you believe it doesn't exist.
- Severity: WARNING (runtime failure), CRITICAL for an unknown/typo-squatted dependency
  added to the manifest.
