import { describe, expect, it } from 'vitest';
import { RunTrace } from '@devdigest/shared';
import type { CiResultArtifact, WorkflowRun } from '@devdigest/shared';
import { listZipEntries, readZipEntry } from '../src/modules/skills/zip.js';
import { namesAgent } from '../src/modules/ci/edited-workflow.domain.js';
import { buildWorkflow } from '../src/modules/ci/workflow.domain.js';
import { buildZip } from '../src/modules/ci/zip.domain.js';
import { MAX_RESULT_BYTES, WORKFLOW_PATH } from '../src/modules/ci/constants.js';
import {
  replacedBy,
  toInstallationDto,
  type Installation,
} from '../src/modules/ci/installation.domain.js';
import {
  acceptResult,
  buildTrace,
  githubReason,
  mayHaveResult,
  onlyInstallation,
  statusOf,
} from '../src/modules/ci/result.domain.js';

/** SPEC-09 rules of the server on plain values. */

const AGENT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SHA = 'a'.repeat(40);

const run = (over: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: 900,
  attempt: 2,
  status: 'completed',
  conclusion: 'success',
  event: 'pull_request',
  path: WORKFLOW_PATH,
  head_sha: SHA,
  head_branch: 'feat/x',
  repository_id: 5,
  head_repository_id: 5,
  pr_number: 7,
  started_at: '2026-12-26T10:00:00Z',
  ...over,
});
const result = (over: Partial<CiResultArtifact> = {}): CiResultArtifact => ({
  repository_id: 5,
  pr_number: 7,
  commit_sha: SHA,
  run_id: 900,
  run_attempt: 2,
  agent_id: AGENT,
  agent: 'Security',
  agent_version: 3,
  provider: 'openrouter',
  model: 'm',
  runner_version: 'abc',
  node_version: 'v22',
  verdict: 'comment',
  findings_count: 1,
  critical: 0,
  warning: 1,
  suggestion: 0,
  blockers: 0,
  grounding: '1/1',
  tokens_in: 10,
  tokens_out: 2,
  cost_usd: null,
  cost_estimated: false,
  duration_ms: 1000,
  ...over,
});
const day = (n: number) => new Date(Date.UTC(2026, 11, n));
const installation = (over: Partial<Installation> = {}): Installation => ({
  id: 'i1',
  agentId: AGENT,
  agentName: 'Security',
  repo: 'acme/api',
  githubRepoId: 5,
  targetType: 'gha',
  installedAt: day(1),
  agentVersion: 3,
  triggers: ['opened'],
  postAs: 'github_review',
  fingerprint: 'f',
  prUrl: null,
  lastAcceptedVersion: null,
  lastAcceptedRunAt: null,
  ...over,
});
const PULL = { base_repo_id: 5, head_ref: 'feat/x' };

describe('acceptResult (AC-33)', () => {
  const reasonOf = (...args: Parameters<typeof acceptResult>) => {
    const res = acceptResult(...args);
    return res.ok ? 'accepted' : res.reason;
  };
  const all = [installation()];

  it('accepts a result that agrees with GitHub', () => {
    expect(acceptResult(result(), run(), PULL, all)).toEqual({
      ok: true,
      result: result(),
      installation: all[0],
    });
  });

  it.each([
    ['invalid', null, run(), PULL, all],
    ['repository', result({ repository_id: 6 }), run(), PULL, all],
    ['repository', result({ repository_id: 6 }), run({ repository_id: 6 }), PULL, all],
    ['commit', result({ commit_sha: 'b'.repeat(40) }), run(), PULL, all],
    ['run', result({ run_id: 901 }), run(), PULL, all],
    ['run', result({ run_attempt: 1 }), run(), PULL, all],
    ['workflow', result(), run({ path: '.github/workflows/other.yml' }), PULL, all],
    ['workflow', result(), run({ event: 'push' }), PULL, all],
    ['workflow', result(), run({ head_repository_id: 99 }), PULL, all],
    ['workflow', result(), run({ head_repository_id: null }), PULL, all],
    ['pull_request', result(), run(), null, all],
    ['pull_request', result(), run(), { ...PULL, base_repo_id: 6 }, all],
    ['pull_request', result(), run(), { ...PULL, head_ref: 'other' }, all],
    ['agent', result({ agent_id: OTHER }), run(), PULL, all],
  ] as const)('%s', (reason, res, r, pull, installed) => {
    expect(reasonOf(res, r, pull, installed)).toBe(reason);
  });

  it('an agent installed only in another repository is not enough', () => {
    const both = [installation(), installation({ id: 'i2', agentId: OTHER, githubRepoId: 6 })];
    expect(reasonOf(result({ agent_id: OTHER }), run(), PULL, both)).toBe('agent');
  });

  it('several checks fail → the first one in the order of the spec', () => {
    const wrong = result({ commit_sha: 'b'.repeat(40), run_id: 1, agent_id: OTHER });
    expect(reasonOf(wrong, run({ event: 'push' }), null, all)).toBe('commit');
    expect(reasonOf({ ...wrong, commit_sha: SHA }, run({ event: 'push' }), null, all)).toBe('run');
    expect(reasonOf(result({ agent_id: OTHER }), run({ event: 'push' }), null, all)).toBe('workflow');
    expect(reasonOf(result({ agent_id: OTHER }), run(), null, all)).toBe('pull_request');
  });
});

describe('statusOf (AC-36)', () => {
  const artifact = { id: 1, name: 'x', size: 100, expired: false };
  it.each([
    ['queued', run({ status: 'queued', conclusion: null }), undefined, 'running', null],
    ['cancelled', run({ conclusion: 'cancelled' }), artifact, null, null],
    ['skipped', run({ conclusion: 'skipped' }), undefined, null, null],
    ['passed without a result', run(), undefined, null, null],
    ['passed, the result expired', run(), { ...artifact, expired: true }, null, null],
    ['failed', run({ conclusion: 'failure' }), undefined, 'failed', null],
    ['timed out', run({ conclusion: 'timed_out' }), undefined, 'failed', null],
    ['failed, expired', run({ conclusion: 'failure' }), { ...artifact, expired: true }, 'failed', 'expired'],
    ['too large', run(), { ...artifact, size: MAX_RESULT_BYTES + 1 }, 'rejected', 'invalid'],
  ] as const)('%s', (_name, r, a, status, reason) => {
    expect(statusOf(r, a)).toEqual({ status, reason });
  });
  it('a red job with a result is read like a green one', () => {
    expect(statusOf(run({ conclusion: 'failure' }), artifact)).toBeNull();
    expect(statusOf(run(), { ...artifact, size: MAX_RESULT_BYTES })).toBeNull();
    expect(mayHaveResult(run({ conclusion: 'failure' }))).toBe(true);
    expect(mayHaveResult(run({ status: 'in_progress' }))).toBe(false);
  });
});

it('the agent of a run without a result is known only with one installation (by the id)', () => {
  const one = installation();
  const elsewhere = installation({ id: 'i3', githubRepoId: 6 });
  expect(onlyInstallation(run(), [one, elsewhere])).toBe(one);
  expect(onlyInstallation(run(), [one, installation({ id: 'i2', agentId: OTHER })])).toBeNull();
  expect(onlyInstallation(run(), [elsewhere])).toBeNull();
});

describe('installations (AC-39, AC-40, AC-41)', () => {
  const first = installation({ lastAcceptedVersion: 3, lastAcceptedRunAt: day(10) });
  const second = installation({ id: 'i2', agentId: OTHER, agentName: 'Style', installedAt: day(5) });

  it('a later export replaces only once its result is accepted', () => {
    expect(replacedBy(first, [first, second])).toBeNull();
    const accepted = { ...second, lastAcceptedVersion: 1, lastAcceptedRunAt: day(11) };
    expect(replacedBy(first, [first, accepted])).toBe('Style');
    expect(replacedBy(accepted, [first, accepted])).toBeNull();
  });
  it('a result of an agent exported EARLIER does not replace', () => {
    const newer = { ...second, lastAcceptedVersion: 1, lastAcceptedRunAt: day(9) };
    expect(replacedBy(newer, [first, newer])).toBeNull();
    const again = { ...first, installedAt: day(12) };
    const accepted = { ...second, lastAcceptedVersion: 1, lastAcceptedRunAt: day(11) };
    expect(replacedBy(again, [again, accepted])).toBeNull();
  });
  it('the same name with another id is another repository', () => {
    const other = { ...second, githubRepoId: 6, lastAcceptedVersion: 1, lastAcceptedRunAt: day(11) };
    expect(replacedBy(first, [first, other])).toBeNull();
  });
  it('active = accepted and not replaced; update = another fingerprint', () => {
    const accepted = { ...second, lastAcceptedVersion: 1, lastAcceptedRunAt: day(11) };
    expect(toInstallationDto(first, [first], 'f', null)).toMatchObject({
      active: true,
      update_available: false,
      replaced_by: null,
      last_run: null,
    });
    expect(toInstallationDto(first, [first, accepted], 'g', null)).toMatchObject({
      active: false,
      update_available: true,
      replaced_by: 'Style',
    });
    expect(toInstallationDto(second, [first, second], 'f', null).active).toBe(false);
  });
});

it('the trace passes RunTrace and holds every value of the result and the link', () => {
  const full = result({ cost_usd: 0.0123, blockers: 4, critical: 41, suggestion: 42, duration_ms: 4321 });
  const trace = RunTrace.parse(buildTrace(full, 'https://github.com/acme/api/actions/runs/900'));
  expect(trace.config).toMatchObject({ source: 'ci', version: '3', pr: 7 });
  const text = JSON.stringify(trace);
  for (const value of Object.values(full)) expect(text).toContain(String(value));
  expect(text).toContain('https://github.com/acme/api/actions/runs/900');
});

describe('namesAgent', () => {
  const generated = buildWorkflow({ agentSlug: 'main', triggers: ['opened'], postAs: 'none' });
  it.each([
    ['the generated text', generated, true],
    ['single quotes', "env:\n  DEVDIGEST_AGENT:   'main'  # mine", true],
    ['no quotes, quoted key, flow', 'env: { "DEVDIGEST_AGENT": main, X: 1 }', true],
    ['the value on the next line', 'env:\n  DEVDIGEST_AGENT:\n    main\n', true],
    ['an old name in a comment', `# DEVDIGEST_AGENT: "old"\n${generated}`, true],
    ['an old name', generated.replaceAll('"main"', '"old"'), false],
    ['an old name in one place', generated.replace('"main"', '"old"'), false],
    ['a name that only starts the same', 'env:\n  DEVDIGEST_AGENT: main-2', false],
    ['only in a comment', '# DEVDIGEST_AGENT: main\non: pull_request', false],
    ['another variable', 'env:\n  MY_DEVDIGEST_AGENT: main', false],
    ['nothing', 'on: pull_request', false],
  ])('%s', (_name, text, expected) => {
    expect(namesAgent(text, 'main')).toBe(expected);
  });
});

describe('buildZip', () => {
  it('is read back with the same paths and texts', () => {
    const files = [
      { path: '.devdigest/agents/a.yaml', contents: 'name: "ї 🙂"\r\n' },
      { path: '.devdigest/memory.jsonl', contents: '' },
      { path: '.devdigest/runner/index.mjs', contents: 'x\n'.repeat(400_000) },
    ];
    const zip = buildZip(files);
    const limits = { maxEntries: 9, maxEntryUncompressed: 5e6, maxTotalUncompressed: 5e6 };
    const read = listZipEntries(zip, limits).map((e) => ({
      path: e.name,
      contents: readZipEntry(zip, e, limits).toString('utf8'),
    }));
    expect(read).toEqual(files);
    expect(buildZip(files).equals(zip)).toBe(true);
  });
});

it('githubReason names the status when there is one', () => {
  expect(githubReason(Object.assign(new Error('Nope'), { status: 403 }))).toBe('GitHub answered 403: Nope');
  expect(githubReason(new Error('Operation timed out'))).toBe('Operation timed out');
});
