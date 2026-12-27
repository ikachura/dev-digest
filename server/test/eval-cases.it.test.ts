// Covers:
// AC-4: opening a draft, once or twice, writes no row
// AC-8: the draft of a finding that has a case names that case
// AC-9: accept, dismiss and deletion of the finding leave the case as it was saved
// AC-14: each reason is a 422 with its code over POST and PUT, and nothing is saved
// AC-15: the 51st case is a 409 that names 50, also when two saves race for the last place
// AC-18: a deleted case leaves the list, and the run that used it stays readable
// AC-77: deleting an agent deletes its cases and its runs
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { EvalCaseInput, EvalExpectation } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const d = (await dockerAvailable()) ? describe : describe.skip;

const PATCH = `@@ -10,2 +10,3 @@
   port: 3000,
+  key: "x",
   url: y,`;
const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
${PATCH}`;
const REVIEW = { verdict: 'comment', summary: 'Read.', score: 100, findings: [] };

const row = (over: Partial<EvalExpectation> = {}): EvalExpectation => ({
  type: 'must_find',
  file: 'src/a.ts',
  start_line: 11,
  end_line: 11,
  ...over,
});
const input = (over: Partial<EvalCaseInput> = {}): EvalCaseInput => ({
  name: 'Key',
  input_diff: DIFF,
  input_meta: { title: 'Add a key', description: null },
  expected_output: [row()],
  ...over,
});
/** A diff of the same file with another hunk header and body. */
const hunk = (text: string) => `${DIFF.slice(0, DIFF.indexOf('@@'))}${text}`;

d('SPEC-11 eval cases over HTTP (Testcontainers pg)', () => {
  let pg: PgFixture;
  let db: PgFixture['handle']['db'];
  let app: FastifyInstance;
  let ws: string;
  let repoId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    db = pg.handle.db;
    const [workspace] = await db.insert(t.workspaces).values({ name: 'default' }).returning();
    ws = workspace!.id;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name: 'cases', fullName: 'acme/cases' })
      .returning();
    repoId = repo!.id;
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db,
      overrides: {
        secrets: new MockSecretsProvider(),
        auth: {
          currentUser: async () => ({ id: 'u', email: 'you@local', name: 'You' }),
          currentWorkspace: async () => ({ id: ws, name: 'default' }),
        },
        llm: { openrouter: new MockLLMProvider('openai', { structured: REVIEW }) },
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  async function newAgent(): Promise<string> {
    const [agent] = await db
      .insert(t.agents)
      .values({
        workspaceId: ws,
        name: `Cases ${seq++}`,
        provider: 'openrouter',
        model: 'm',
        systemPrompt: 'Review it.',
      })
      .returning();
    return agent!.id;
  }

  async function newFinding(agentId: string) {
    const [pull] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId,
        number: ++seq,
        title: 'Add a key',
        author: 'dev',
        branch: 'b',
        base: 'main',
        headSha: 'sha',
      })
      .returning();
    await db.insert(t.prFiles).values({ prId: pull!.id, path: 'src/a.ts', patch: PATCH });
    const [review] = await db
      .insert(t.reviews)
      .values({ workspaceId: ws, prId: pull!.id, agentId, kind: 'review' })
      .returning();
    const [finding] = await db
      .insert(t.findings)
      .values({
        reviewId: review!.id,
        file: 'src/a.ts',
        startLine: 11,
        endLine: 11,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded key',
        rationale: 'r',
        confidence: 1,
      })
      .returning();
    return { findingId: finding!.id, reviewId: review!.id };
  }

  const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, payload });
  const save = (agentId: string, body: object) => post(`/agents/${agentId}/eval-cases`, body);
  const casesOf = (agentId: string) =>
    db
      .select()
      .from(t.evalCases)
      .where(eq(t.evalCases.agentId, agentId))
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
  const stored = async () => [await db.select().from(t.evalCases), await db.select().from(t.evalRuns)];

  it('AC-4, AC-8: a draft stores nothing, and names the case that the finding has', async () => {
    const agent = await newAgent();
    const { findingId } = await newFinding(agent);
    expect((await post(`/findings/${findingId}/accept`)).statusCode).toBe(200);
    const url = `/findings/${findingId}/eval-draft`;
    const before = await stored();

    const first = await app.inject({ url });
    const second = await app.inject({ url });

    expect(first.statusCode).toBe(200);
    expect(second.json()).toMatchObject({ case_id: null, decision: 'accepted', diff_missing: false });
    expect(await stored()).toEqual(before);

    const created = await save(agent, first.json());
    expect(created.statusCode).toBe(201);
    expect((await app.inject({ url })).json().case_id).toBe(created.json().id);
  });

  it('AC-9: a later dismissal and the deletion of the finding leave the case', async () => {
    const agent = await newAgent();
    const { findingId, reviewId } = await newFinding(agent);
    await post(`/findings/${findingId}/accept`);
    const draft = (await app.inject({ url: `/findings/${findingId}/eval-draft` })).json();
    expect((await save(agent, draft)).statusCode).toBe(201);
    const [saved] = await casesOf(agent);
    // made from an accepted finding
    expect(saved!.expectedOutput).toMatchObject([{ type: 'must_find', start_line: 11 }]);

    for (const action of ['dismiss', 'accept', 'dismiss']) {
      expect((await post(`/findings/${findingId}/${action}`)).statusCode).toBe(200);
    }
    expect(await casesOf(agent)).toEqual([saved]);

    const removed = await app.inject({ method: 'DELETE', url: `/reviews/${reviewId}` });
    expect(removed.statusCode).toBe(200);
    expect(await db.select().from(t.findings).where(eq(t.findings.id, findingId))).toEqual([]);
    // only the link is gone
    expect(await casesOf(agent)).toEqual([{ ...saved, findingId: null }]);
  });

  it.each<[string, Partial<EvalCaseInput>, object[]]>([
    ['an empty name', { name: '  ' }, [{ code: 'name_empty' }]],
    [
      'a diff over 64 KB',
      { input_diff: `${DIFF}\n+${'x'.repeat(65_536)}` },
      // a diff that is too large is not parsed, so no row is checked against it
      [{ code: 'diff_too_large' }],
    ],
    ['a NUL character', { input_diff: `${DIFF}\0` }, [{ code: 'forbidden_characters' }]],
    [
      'a diff without a hunk',
      { input_diff: 'no diff', expected_output: [] },
      [{ code: 'diff_without_hunks' }],
    ],
    [
      'a hunk that declares lines and has none',
      { input_diff: hunk('@@ -1,0 +1,5 @@'), expected_output: [] },
      [{ code: 'diff_unreadable' }],
    ],
    [
      'a header number above 2^31 - 1',
      { input_diff: hunk('@@ -1 +2147483648 @@\n+a'), expected_output: [] },
      [{ code: 'diff_unreadable' }],
    ],
    [
      '21 expectations',
      { expected_output: Array.from({ length: 21 }, () => row()) },
      [{ code: 'too_many_expectations' }],
    ],
    [
      'a first line after the last',
      { expected_output: [row(), row({ start_line: 12, end_line: 11 })] },
      [{ code: 'lines_reversed', index: 1 }],
    ],
    [
      'lines outside the diff',
      { expected_output: [row({ start_line: 40, end_line: 41 })] },
      [{ code: 'outside_diff', index: 0 }],
    ],
    [
      'must_find and must_not_flag on one line',
      { expected_output: [row(), row({ type: 'must_not_flag' })] },
      [
        { code: 'contradiction', index: 0 },
        { code: 'contradiction', index: 1 },
      ],
    ],
  ])('AC-14: refuses %s on create and on edit', async (_reason, over, problems) => {
    const agent = await newAgent();
    const kept = (await save(agent, input())).json();
    const before = await casesOf(agent);

    const created = await save(agent, input(over));
    const edited = await app.inject({
      method: 'PUT',
      url: `/eval-cases/${kept.id}`,
      payload: input(over),
    });

    for (const res of [created, edited]) {
      expect(res.statusCode).toBe(422);
      expect(res.json().error).toMatchObject({ code: 'invalid_eval_case' });
      expect(res.json().error.details).toEqual({ problems });
    }
    expect(await casesOf(agent)).toEqual(before);
  });

  it.each<[string, unknown]>([
    ['is not a list', 'not json'],
    ['has an unknown type', [{ ...row(), type: 'maybe' }]],
    ['has an unknown field', [{ ...row(), extra: 1 }]],
    ['has a line that is no integer', [{ ...row(), start_line: 1.5 }]],
  ])('AC-14: refuses an expected output that %s', async (_reason, expected_output) => {
    const agent = await newAgent();

    const res = await save(agent, { ...input(), expected_output });

    expect([res.statusCode, res.json().error.code]).toEqual([422, 'validation_error']);
    expect(await casesOf(agent)).toEqual([]);
  });

  it('AC-15: one of two saves takes the 50th place, and the 51st is refused', async () => {
    const agent = await newAgent();
    await db.insert(t.evalCases).values(
      Array.from({ length: 49 }, (_, i) => ({
        workspaceId: ws,
        agentId: agent,
        name: `Case ${i}`,
        inputDiff: DIFF,
        inputMeta: { title: null, description: null },
        expectedOutput: [],
      })),
    );

    const race = await Promise.all([save(agent, input()), save(agent, input())]);
    const later = await save(agent, input());

    expect(race.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect([later.statusCode, later.json().error.code]).toEqual([409, 'eval_case_limit']);
    expect(later.json().error.message).toContain('50');
    expect(await casesOf(agent)).toHaveLength(50);
  });

  async function ranCase(agent: string) {
    const created = (await save(agent, input({ name: 'Ran' }))).json();
    const launched = await post(`/agents/${agent}/eval-runs`, { trials: 1 });
    expect(launched.statusCode).toBe(201);
    const runId: string = launched.json().run_id;
    await vi.waitFor(
      async () => {
        const [run] = await db.select().from(t.evalRuns).where(eq(t.evalRuns.id, runId));
        expect(run!.status).toBe('done');
      },
      { timeout: 10_000, interval: 10 },
    );
    return { caseId: created.id as string, runId };
  }

  it('AC-18: the run of a deleted case stays readable', async () => {
    const agent = await newAgent();
    const { caseId, runId } = await ranCase(agent);

    const removed = await app.inject({ method: 'DELETE', url: `/eval-cases/${caseId}` });

    expect([removed.statusCode, removed.json().id]).toEqual([200, caseId]);
    expect((await app.inject({ url: `/eval-cases/${caseId}` })).statusCode).toBe(404);
    const view = (await app.inject({ url: `/agents/${agent}/evals` })).json();
    expect(view.cases).toEqual([]);
    const detail = await app.inject({ url: `/eval-runs/${runId}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().cases).toMatchObject([
      { exists: false, case: { case_id: caseId, name: 'Ran', input_diff: DIFF }, trials: [{}] },
    ]);
  });

  it('AC-77: deleting the agent deletes its cases, runs and trials', async () => {
    const agent = await newAgent();
    const { runId } = await ranCase(agent);
    const left = async () => [
      (await casesOf(agent)).length,
      (await db.select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agent))).length,
      (await db.select().from(t.evalRunResults).where(eq(t.evalRunResults.runId, runId))).length,
    ];
    expect(await left()).toEqual([1, 1, 1]);

    const removed = await app.inject({ method: 'DELETE', url: `/agents/${agent}` });

    expect(removed.statusCode).toBe(200);
    expect(await left()).toEqual([0, 0, 0]);
  });
});
