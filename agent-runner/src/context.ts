import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { RunnerError } from './errors.js';

/** Environment of the job; GitHub Actions sets the `GITHUB_*` variables. */
export type CiEnv = Record<string, string | undefined>;

export interface PrContext {
  apiUrl: string;
  owner: string;
  repo: string;
  repositoryId: number;
  prNumber: number;
  /** Both commits come from the event, so they are the ones that started the job. */
  baseSha: string;
  headSha: string;
  /** Base branch of the event; the PR may have another one by now. */
  baseRef: string;
  runId: number;
  runAttempt: number;
  /** PR title and description (untrusted, author-controlled). */
  title: string;
  body: string;
}

const Sha = z.string().regex(/^[0-9a-f]{40}$/);

const PullRequestEvent = z.object({
  pull_request: z.object({
    number: z.number().int().positive(),
    title: z.string().nullish(),
    body: z.string().nullish(),
    base: z.object({ sha: Sha, ref: z.string().min(1) }),
    head: z.object({ sha: Sha }),
  }),
});

function readEvent(eventPath: string | undefined, readFile: typeof readFileSync) {
  let payload: unknown = null;
  try {
    payload = JSON.parse(readFile(eventPath ?? '', 'utf8') as unknown as string);
  } catch {
    // Reported below: no payload fails the schema.
  }
  const event = PullRequestEvent.safeParse(payload);
  if (!event.success) {
    throw new RunnerError('GITHUB_EVENT_PATH must point to the event of a pull request');
  }
  return event.data.pull_request;
}

function positiveInt(env: CiEnv, name: string): number {
  const value = Number(env[name]);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RunnerError(`${name} must be a positive whole number`);
  }
  return value;
}

/** The pull request, the commit and the workflow run this job belongs to. */
export function resolvePrContext(env: CiEnv, readFile: typeof readFileSync = readFileSync): PrContext {
  const name = env.GITHUB_REPOSITORY?.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!name) throw new RunnerError('GITHUB_REPOSITORY must be "owner/name"');
  const pr = readEvent(env.GITHUB_EVENT_PATH, readFile);

  return {
    apiUrl: (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, ''),
    owner: name[1]!,
    repo: name[2]!,
    repositoryId: positiveInt(env, 'GITHUB_REPOSITORY_ID'),
    prNumber: pr.number,
    baseSha: pr.base.sha,
    headSha: pr.head.sha,
    baseRef: pr.base.ref,
    runId: positiveInt(env, 'GITHUB_RUN_ID'),
    runAttempt: positiveInt(env, 'GITHUB_RUN_ATTEMPT'),
    title: pr.title ?? '',
    body: pr.body ?? '',
  };
}
