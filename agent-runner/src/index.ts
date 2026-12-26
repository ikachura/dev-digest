/**
 * @devdigest/agent-runner — the command line.
 *
 * - `node .devdigest/runner/index.mjs` — the review, started by the generated workflow
 *   (`server/src/modules/ci/workflow.domain.ts`). Exit 0 only for the outcomes
 *   `reviewed` and `nothing_to_review`, also written to `GITHUB_OUTPUT`.
 * - `node dist/index.js check-workflow` — for the studio: workflow text on stdin,
 *   exit 0 = accepted, 2 = refused with the reason on stdout, else = could not check.
 *
 * Secrets come from `process.env` on purpose: the runner works outside the server and
 * its `SecretsProvider`, in the CI of the target repository.
 *
 * The logic is in `run.ts`; this file wires it to the real world and is the only one
 * that prints. Everything printed goes through `clean`.
 */
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import type { LLMProvider } from '@devdigest/shared';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { runCi, type Outcome, type RunCiResult } from './run.js';
import type { CiEnv } from './context.js';
import type { FetchLike } from './github.js';
import { errorKind } from './errors.js';
import { refuseWorkflow } from './workflow-check.js';

/** Different for every build: the hash of the running file itself. */
export function runnerVersion(file = fileURLToPath(import.meta.url)): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12);
}

/** One line, without the secrets and without a start of another workflow command. */
function clean(text: string, secrets: (string | undefined)[]): string {
  let line = text;
  for (const secret of secrets) {
    for (const value of [secret, secret?.trim()]) if (value) line = line.replaceAll(value, '***');
  }
  return line.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replaceAll('##[', '## [');
}

function summary(result: RunCiResult): { level: 'notice' | 'error'; text: string } {
  switch (result.outcome) {
    case 'nothing_to_review':
      return { level: 'notice', text: "Nothing to review: only DevDigest's own files are changed." };
    case 'failed':
      return { level: 'error', text: result.error };
    default: {
      const { findings_count, blockers, grounding } = result.artifact;
      return {
        level: result.outcome === 'blocked' ? 'error' : 'notice',
        text:
          `Review finished: ${findings_count} finding(s), ${blockers} at or above the limit ` +
          `"${result.failOn}" (grounding: ${grounding}).`,
      };
    }
  }
}

const PASSING: readonly Outcome[] = ['reviewed', 'nothing_to_review'];

export async function main(
  env: CiEnv = process.env,
  deps: { llm?: LLMProvider; fetchImpl?: FetchLike; print?: (line: string) => void } = {},
): Promise<number> {
  const secrets = [env.OPENROUTER_API_KEY, env.GITHUB_TOKEN];
  const write = deps.print ?? ((line: string) => console.log(line));
  const say = (text: string) => write(`[agent-runner] ${clean(text, secrets)}`);
  const annotate = (level: 'notice' | 'warning' | 'error', text: string) =>
    write(`::${level}::${clean(text, secrets).replaceAll('%', '%25')}`);

  const version = runnerVersion();
  say(`DevDigest runner ${version}, Node ${process.version}`);

  const result = await runCi({
    devdigestDir: env.DEVDIGEST_DIR || path.join(process.cwd(), '.devdigest'),
    resultPath: env.DEVDIGEST_RESULT_PATH || path.join(process.cwd(), 'devdigest-result.json'),
    env,
    llm: deps.llm ?? new OpenRouterProvider(env.OPENROUTER_API_KEY?.trim() ?? ''),
    runnerVersion: version,
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
  });

  const { level, text } = summary(result);
  annotate(level, text);
  if ('warning' in result && result.warning) annotate('warning', result.warning);
  // The last step of the workflow passes only with a known outcome (AC-24).
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `outcome=${result.outcome}\n`);
  return PASSING.includes(result.outcome) ? 0 : 1;
}

async function checkWorkflow(): Promise<number> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const reason = refuseWorkflow(Buffer.concat(chunks).toString('utf8'));
  if (reason === null) return 0;
  process.stdout.write(`${reason}\n`);
  return 2;
}

// Only when executed directly, never on import by a test. Both sides are real paths:
// `import.meta.url` is percent-encoded and has its symlinks resolved, `argv[1]` is
// neither. A mismatch would exit 0 without a review.
const isDirectRun =
  process.argv[1] != null &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);

if (isDirectRun) {
  // Until an outcome is known the exit code is a failure, also if Node ends early.
  process.exitCode = 1;
  (process.argv[2] === 'check-workflow' ? checkWorkflow() : main()).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      console.log(`::error::The DevDigest runner stopped (${errorKind(err)}).`);
    },
  );
}
