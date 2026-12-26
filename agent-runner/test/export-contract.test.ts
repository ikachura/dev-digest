import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import type { CiPostAs, CiTrigger } from '@devdigest/shared';
import { buildAgentFiles, type ManifestAgent } from '@devdigest/ci/manifest.domain.js';
import { buildWorkflow } from '@devdigest/ci/workflow.domain.js';
import { CHECK_NAME, EXPORT_BRANCH, RUNNER_PATH } from '@devdigest/ci/constants.js';
import { loadManifest } from '../src/manifest.js';
import { loadSkillBodies } from '../src/skills.js';
import { refuseWorkflow } from '../src/workflow-check.js';

/** The files the studio writes, read by the runner and run as GitHub would (SPEC-09). */

let root: string;
beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'devdigest-export-'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

let folders = 0;
function newRepo(files: { path: string; contents: string }[]): string {
  const dir = path.join(root, `repo ${++folders}`);
  mkdirSync(dir);
  for (const f of files) {
    mkdirSync(path.dirname(path.join(dir, f.path)), { recursive: true });
    writeFileSync(path.join(dir, f.path), f.contents);
  }
  return dir;
}

const agent: ManifestAgent = {
  id: '3f0c1c0e-1111-4222-8333-444455556666',
  name: 'Security Reviewer',
  version: 7,
  provider: 'openrouter',
  model: 'deepseek/deepseek-v4-flash',
  system_prompt: 'You review.',
  strategy: 'auto',
  ci_fail_on: 'warning',
};

describe('the manifest and the skills (U2.3, AC-5)', () => {
  it.each([
    'quotes " and \' and `',
    'a # b\n# c',
    'key: value: more',
    'tab\there\n\tand first',
    'emoji 🧪 і кирилиця',
    'one\n\n\ntwo',
    '    leading spaces\n  less',
    '\n\nstarts empty',
    'windows\r\nlines\r\n',
    'ends with a line feed\n',
    'ends with spaces   ',
    '--- \n... \n%YAML 1.1\n&a *a !b |2-',
    'nbsp\u00a0 nel\u0085 ls\u2028 bom\ufeff nul\u0000 end',
    '',
  ])('gives back %j', (text) => {
    const { agentSlug, files } = buildAgentFiles({ ...agent, system_prompt: text, name: `N ${text}` }, [
      { name: 'b', text },
      { name: 'B', text: `second ${text}` },
    ]);
    const dir = path.join(newRepo(files), '.devdigest');
    const manifest = loadManifest(dir, agentSlug);
    expect(manifest).toEqual({
      ...agent,
      system_prompt: text,
      name: `N ${text}`,
      skills: ['b', 'b-2'],
    });
    expect(loadSkillBodies(dir, manifest.skills)).toEqual([text, `second ${text}`]);
  });
});

interface Step {
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  'timeout-minutes'?: number;
}
interface Workflow {
  name: string;
  on: Record<string, { types: string[] }>;
  permissions: Record<string, string>;
  jobs: Record<string, { name: string; steps: Step[]; 'timeout-minutes': number; permissions?: unknown }>;
}

const generate = (triggers: CiTrigger[] = ['opened', 'synchronize'], postAs: CiPostAs = 'github_review') =>
  buildWorkflow({ agentSlug: 'security-reviewer', triggers, postAs });
const steps = (parse(generate()) as Workflow).jobs.review!.steps;
const step = (id: string) => steps.find((s) => s.id === id)!;
const last = steps.at(-1)!;

describe('the workflow as YAML (U2.4, AC-19, AC-20)', () => {
  it.each([
    [['opened'], 'none'],
    [['opened', 'synchronize', 'reopened'], 'pr_comment'],
  ] as [CiTrigger[], CiPostAs][])('%j %s', (triggers, postAs) => {
    const text = generate(triggers, postAs);
    expect(refuseWorkflow(text)).toBeNull();
    const w = parse(text) as Workflow;
    // `edited` is no choice of the user: it is there for a changed base branch.
    expect(w.on).toEqual({ pull_request: { types: [...triggers, 'edited'] } });
    expect(w.permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
    expect(Object.keys(w.jobs)).toEqual(['review']);
    const job = w.jobs.review!;
    expect(job.name).toBe(CHECK_NAME);
    expect(job.permissions).toBeUndefined();

    const uses = job.steps.flatMap((s) => s.uses ?? []);
    expect(uses).toHaveLength(3);
    for (const u of uses) expect(u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/);
    const withKey = job.steps.filter((s) => JSON.stringify(s).includes('secrets.'));
    expect(withKey).toEqual([expect.objectContaining({ id: 'review', run: `node ${RUNNER_PATH}` })]);
    expect(withKey[0]!.env!.DEVDIGEST_POST_AS).toBe(postAs);
    for (const s of job.steps) expect(s.run ?? '').not.toContain('${{');

    const checkouts = job.steps.filter((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkouts.map((s) => s.with)).toEqual([
      expect.objectContaining({
        ref: '${{ github.event.pull_request.base.sha }}',
        'persist-credentials': false,
      }),
    ]);
  });
});

/** Runs a script like GitHub does (`bash -e`) and gives its exit code, outputs and log. */
function bash(script: string, cwd: string, env: Record<string, string>) {
  const output = path.join(cwd, `output-${++folders}`);
  writeFileSync(output, '');
  const res = spawnSync('bash', ['-e', '-c', script], {
    cwd,
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', ...env, GITHUB_OUTPUT: output },
  });
  const outputs = Object.fromEntries(
    readFileSync(output, 'utf8').split('\n').filter(Boolean).map((l) => l.split('=')),
  ) as Record<string, string>;
  return { ok: res.status === 0, outputs, log: res.stdout };
}

const installedFiles = [
  { path: RUNNER_PATH, contents: '' },
  { path: '.devdigest/agents/security-reviewer.yaml', contents: '' },
];

interface Job {
  installed: { path: string; contents: string }[];
  headRef: string;
  headRepo: string;
  /** What the runner writes as its outcome (null = nothing) and its exit code. */
  outcome: string | null;
  exit: number;
}

/** Walks the job with the real scripts and the real `if` texts of the workflow. */
function walk(job: Job) {
  const cwd = newRepo(job.installed);
  const outputs: Record<string, Record<string, string>> = {};
  const ran: string[] = [];
  let failed = false;
  let log = '';

  for (const s of steps) {
    const text = (s.if ?? 'success()').replace(/^\$\{\{|\}\}$/g, '').trim();
    // Without a status function GitHub adds `success() &&`.
    const condition = /\b(success|failure|always|cancelled)\(\)/.test(text) ? text : `success() && ${text}`;
    const js = condition.replace(/steps\.(\w+)\.outputs\.(\w+)/g, 'get("$1", "$2")');
    const runs = new Function('get', 'success', 'cancelled', `return ${js}`)(
      (id: string, name: string) => outputs[id]?.[name] ?? '',
      () => !failed,
      () => false,
    ) as boolean;
    if (!runs) continue;

    ran.push(s.id ?? s.uses?.split('@')[0] ?? 'outcome');
    if (s.uses) continue;
    if (s.id === 'review') {
      outputs.review = job.outcome === null ? {} : { outcome: job.outcome };
      if (job.exit !== 0) failed = true;
      continue;
    }
    const values: Record<string, string> = {
      '${{ github.event.pull_request.head.ref }}': job.headRef,
      '${{ github.event.pull_request.head.repo.id }}': job.headRepo,
      '${{ github.event.pull_request.base.repo.id }}': '1',
      '${{ steps.review.outputs.outcome }}': outputs.review?.outcome ?? '',
    };
    const env = Object.fromEntries(Object.entries(s.env ?? {}).map(([k, v]) => [k, values[v] ?? v]));
    expect(JSON.stringify(env)).not.toContain('${{');
    const res = bash(s.run!, cwd, env);
    if (s.id) outputs[s.id] = res.outputs;
    if (!res.ok) failed = true;
    log += res.log;
  }
  return { green: !failed, ran, log };
}

describe('the job (U2.4, AC-24, AC-25)', () => {
  const before = ['actions/checkout', 'installed'];
  const whole = [...before, 'actions/setup-node', 'review', 'actions/upload-artifact', 'outcome'];
  const normal: Job = { installed: installedFiles, headRef: 'feature', headRepo: '1', outcome: 'reviewed', exit: 0 };
  const missing: Job = { ...normal, installed: [] };

  it.each<[string, Job, boolean, string[], RegExp]>([
    ['the first export PR', { ...missing, headRef: EXPORT_BRANCH }, true, before, /::notice::.*not installed/],
    ['the same branch name from a fork', { ...missing, headRef: EXPORT_BRANCH, headRepo: '2' }, false, before, /::error::.*Update the branch/],
    ['a deleted fork', { ...missing, headRef: EXPORT_BRANCH, headRepo: '' }, false, before, /::error::/],
    ['not installed, another branch', missing, false, before, /::error::.*Update the branch/],
    ['a branch name with a command', { ...missing, headRef: '$(echo ready=true)"; exit 0; "' }, false, before, /::error::/],
    ['only the runner is there', { ...missing, installed: installedFiles.slice(0, 1) }, false, before, /::error::/],
    ['only the manifest is there', { ...missing, installed: installedFiles.slice(1) }, false, before, /::error::/],
    ['a review below the limit', normal, true, whole, /^$/],
    ['nothing to review', { ...normal, outcome: 'nothing_to_review' }, true, whole, /^$/],
    ['blocked', { ...normal, outcome: 'blocked', exit: 1 }, false, whole, /outcome: blocked/],
    ['failed', { ...normal, outcome: 'failed', exit: 1 }, false, whole, /outcome: failed/],
    ['a silent end of the runner', { ...normal, outcome: null }, false, whole, /outcome: none/],
    ['blocked with exit code 0', { ...normal, outcome: 'blocked' }, false, whole, /outcome: blocked/],
  ])('%s', (_name, job, green, ran, log) => {
    const res = walk(job);
    expect(res).toEqual({ green, ran, log: expect.stringMatching(log) });
  });

  it('writes `ready` and refuses an empty outcome in the scripts themselves', () => {
    const cwd = newRepo(installedFiles);
    const env = { DEVDIGEST_AGENT: 'security-reviewer', HEAD_REF: 'x', HEAD_REPO_ID: '1', BASE_REPO_ID: '1' };
    expect(bash(step('installed').run!, cwd, env)).toMatchObject({ ok: true, outputs: { ready: 'true' } });
    expect(bash(step('installed').run!, cwd, { ...env, DEVDIGEST_AGENT: 'other' })).toMatchObject({
      ok: false,
      outputs: { ready: 'false' },
    });
    expect(bash(last.run!, cwd, { OUTCOME: '' }).ok).toBe(false);
    expect(existsSync(path.join(cwd, RUNNER_PATH))).toBe(true);
  });
});
