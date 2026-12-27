import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import { EVAL_SEED_CASES } from '../src/db/seed-eval-cases.js';
import * as t from '../src/db/schema.js';

/** SPEC-11 AC-67 — the seed adds missing curated cases and never changes an existing one. */

const d = (await dockerAvailable()) ? describe : describe.skip;
const IDS = EVAL_SEED_CASES.map((c) => c.id);

d('SPEC-11 seed of the curated eval cases (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let agentId: string;

  const rows = () =>
    pg.handle.db
      .select()
      .from(t.evalCases)
      .where(eq(t.evalCases.agentId, agentId))
      .orderBy(t.evalCases.id);

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    const [agent] = await pg.handle.db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, 'General Reviewer')));
    agentId = agent!.id;
  }, 120_000);

  afterAll(async () => {
    await pg?.stop();
  });

  it('gives General Reviewer the 10 cases, also after a second seed', async () => {
    await seed(pg.handle.db);
    const stored = (await rows()).map((r) => ({
      id: r.id,
      name: r.name,
      input_diff: r.inputDiff,
      input_meta: r.inputMeta,
      expected_output: r.expectedOutput,
      notes: r.notes,
    }));
    // every field of the file arrives, and nothing is added twice
    expect(stored).toEqual(EVAL_SEED_CASES);

    const others = await pg.handle.db.select().from(t.evalCases).where(ne(t.evalCases.agentId, agentId));
    // the other agents get none
    expect(others).toHaveLength(0);
  });

  it('keeps an edited case and brings a deleted one back', async () => {
    const [edited, deleted] = [IDS[0]!, IDS[1]!];
    await pg.handle.db
      .update(t.evalCases)
      .set({ name: 'Mine now', expectedOutput: [] })
      .where(eq(t.evalCases.id, edited));
    await pg.handle.db.delete(t.evalCases).where(eq(t.evalCases.id, deleted));

    await seed(pg.handle.db);

    const stored = await rows();
    // the work of the user is not overwritten
    expect(stored.find((r) => r.id === edited)).toMatchObject({ name: 'Mine now', expectedOutput: [] });
    // all ten are there again
    expect(stored.map((r) => r.id)).toEqual(IDS);
  });

  it('stops at 50 cases of the agent', async () => {
    const own = Array.from({ length: 48 }, (_, i) => ({
      workspaceId,
      agentId,
      name: `own ${i}`,
      inputDiff: 'diff',
    }));
    await pg.handle.db.delete(t.evalCases).where(inArray(t.evalCases.id, IDS));
    await pg.handle.db.insert(t.evalCases).values(own);

    await seed(pg.handle.db);

    // the limit of cases per agent holds for the seed too
    expect(await rows()).toHaveLength(50);
  });
});
