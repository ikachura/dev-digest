import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[skills-library] Docker not available — skipping integration tests.');
}

/**
 * M2 Skills library against real Postgres: CRUD + workspace scoping, 409 on a
 * duplicate name, version bump on body change only, `agent_count`, delete
 * cascading agent_skills, and import preview never writing.
 */
d('skills library (Testcontainers pg)', () => {
  let pg: PgFixture;
  let foreignSkillId: string;
  let app: Awaited<ReturnType<typeof buildApp>>;

  const input = (name: string) => ({
    name,
    description: 'Flag things.',
    type: 'rubric' as const,
    body: '# Rule\nFlag it.',
  });

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [otherWs] = await db.insert(t.workspaces).values({ name: 'other-tenant' }).returning();
    const [foreign] = await db
      .insert(t.skills)
      .values({
        workspaceId: otherWs!.id,
        name: 'shared-name',
        description: 'd',
        type: 'custom',
        source: 'manual',
        body: 'b',
      })
      .returning();
    foreignSkillId = foreign!.id;
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  async function createSkill(name: string, extra: Record<string, unknown> = {}) {
    const res = await app.inject({ method: 'POST', url: '/skills', payload: { ...input(name), ...extra } });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; version: number; source: string; agent_count?: number };
  }

  async function skillRowCount() {
    const [r] = await pg.handle.db.select({ n: count() }).from(t.skills);
    return Number(r!.n);
  }

  it('create → v1 + snapshot; defaults source=manual, enabled=true', async () => {
    const s = await createSkill('created-one');
    expect(s).toMatchObject({ version: 1, source: 'manual', enabled: true, agent_count: 0 });
    const imported = await createSkill('imported-one', { source: 'imported_url', enabled: false });
    expect(imported).toMatchObject({ source: 'imported_url', enabled: false });

    const versions = (await app.inject({ method: 'GET', url: `/skills/${s.id}/versions` })).json();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ version: 1, body: '# Rule\nFlag it.' });
    expect(typeof versions[0].created_at).toBe('string');
  });

  it('validates body (bad slug → 422)', async () => {
    const res = await app.inject({ method: 'POST', url: '/skills', payload: input('Bad Name') });
    expect(res.statusCode).toBe(422);
  });

  it('scopes reads/writes to the workspace (foreign id → 404, list excludes it)', async () => {
    const list = (await app.inject({ method: 'GET', url: '/skills' })).json() as Array<{ id: string }>;
    expect(list.some((s) => s.id === foreignSkillId)).toBe(false);
    for (const req of [
      { method: 'GET' as const, url: `/skills/${foreignSkillId}` },
      { method: 'GET' as const, url: `/skills/${foreignSkillId}/versions` },
      { method: 'POST' as const, url: `/skills/${foreignSkillId}/versions/1/restore` },
      { method: 'PUT' as const, url: `/skills/${foreignSkillId}`, payload: { body: 'hijack' } },
      { method: 'DELETE' as const, url: `/skills/${foreignSkillId}` },
    ]) {
      const res = await app.inject(req);
      expect(res.statusCode).toBe(404);
    }
    const [row] = await pg.handle.db.select().from(t.skills).where(eq(t.skills.id, foreignSkillId));
    expect(row?.body).toBe('b');
    // The foreign workspace's name is free here.
    await createSkill('shared-name');
  });

  it('409 skill_name_taken on create and on rename', async () => {
    await createSkill('dup-a');
    const b = await createSkill('dup-b');
    const create = await app.inject({ method: 'POST', url: '/skills', payload: input('dup-a') });
    expect(create.statusCode).toBe(409);
    expect(create.json().error.code).toBe('skill_name_taken');
    const rename = await app.inject({ method: 'PUT', url: `/skills/${b.id}`, payload: { name: 'dup-a' } });
    expect(rename.statusCode).toBe(409);
    expect(rename.json().error.code).toBe('skill_name_taken');
    // Renaming to its own name is fine.
    const same = await app.inject({ method: 'PUT', url: `/skills/${b.id}`, payload: { name: 'dup-b' } });
    expect(same.statusCode).toBe(200);
  });

  it('bumps the version on a name, description, type or body change (not enabled); newest first', async () => {
    const s = await createSkill('versioned');
    const put = (payload: Record<string, unknown>) =>
      app.inject({ method: 'PUT', url: `/skills/${s.id}`, payload });

    expect((await put({ enabled: false })).json()).toMatchObject({ version: 1, enabled: false });
    expect((await put({ body: '# Rule\nFlag it.' })).json().version).toBe(1);

    const meta = await put({ name: 'versioned-renamed', description: 'New', type: 'security' });
    expect(meta.statusCode).toBe(200);
    expect(meta.json()).toMatchObject({ version: 2, name: 'versioned-renamed', type: 'security' });
    expect((await put({ description: 'Newer' })).json().version).toBe(3);
    expect((await put({ body: 'v4 body', enabled: true })).json()).toMatchObject({ version: 4, enabled: true });

    const versions = (await app.inject({ method: 'GET', url: `/skills/${s.id}/versions` })).json();
    expect(versions.map((v: { version: number }) => v.version)).toEqual([4, 3, 2, 1]);
    expect(versions[0]).toMatchObject({ body: 'v4 body', name: 'versioned-renamed', description: 'Newer', type: 'security' });
    expect(versions[3]).toMatchObject({ name: 'versioned', type: 'rubric' });

    const got = (await app.inject({ method: 'GET', url: `/skills/${s.id}` })).json();
    expect(got).toMatchObject({ version: 4, body: 'v4 body' });

    expect((await put({})).statusCode).toBe(422);
  });

  it('restore saves an old body as a new version marked restored_from; same body is a no-op', async () => {
    const s = await createSkill('restorable');
    const put = (body: string) => app.inject({ method: 'PUT', url: `/skills/${s.id}`, payload: { body } });
    const restore = (v: number | string) =>
      app.inject({ method: 'POST', url: `/skills/${s.id}/versions/${v}/restore` });
    await put('v2 body');

    const res = await restore(1);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ version: 3, body: '# Rule\nFlag it.' });

    const versions = (await app.inject({ method: 'GET', url: `/skills/${s.id}/versions` })).json();
    expect(versions.map((v: { version: number; restored_from: number | null }) => [v.version, v.restored_from])).toEqual([
      [3, 1],
      [2, null],
      [1, null],
    ]);

    // v1 now equals the live skill → nothing new.
    expect((await restore(1)).json().version).toBe(3);

    // Restore brings metadata back too.
    await app.inject({ method: 'PUT', url: `/skills/${s.id}`, payload: { name: 'restorable-renamed', type: 'security' } });
    expect((await restore(1)).json()).toMatchObject({ version: 5, name: 'restorable', type: 'rubric' });
    expect((await restore(9)).statusCode).toBe(404);
    expect((await restore('zero')).statusCode).toBe(422);
  });

  it('restore refuses an old name that another skill took since (409), and changes nothing', async () => {
    const s = await createSkill('old-name');
    await app.inject({ method: 'PUT', url: `/skills/${s.id}`, payload: { name: 'new-name' } });
    await createSkill('old-name'); // someone took the old name

    const res = await app.inject({ method: 'POST', url: `/skills/${s.id}/versions/1/restore` });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('skill_name_taken');
    const got = (await app.inject({ method: 'GET', url: `/skills/${s.id}` })).json();
    expect(got).toMatchObject({ name: 'new-name', version: 2 });
  });

  it('agent_count on list/get; delete → 204 and cascades agent_skills', async () => {
    const s = await createSkill('linked');
    const agentIds: string[] = [];
    for (const name of ['A1', 'A2']) {
      const res = await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.' },
      });
      agentIds.push(res.json().id);
      await app.inject({ method: 'POST', url: `/agents/${res.json().id}/skills`, payload: { skill_ids: [s.id] } });
    }
    const list = (await app.inject({ method: 'GET', url: '/skills' })).json() as Array<{
      id: string;
      agent_count?: number;
    }>;
    expect(list.find((x) => x.id === s.id)?.agent_count).toBe(2);
    expect(list.every((x) => typeof x.agent_count === 'number')).toBe(true);
    expect((await app.inject({ method: 'GET', url: `/skills/${s.id}` })).json().agent_count).toBe(2);

    const del = await app.inject({ method: 'DELETE', url: `/skills/${s.id}` });
    expect(del.statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/skills/${s.id}` })).statusCode).toBe(404);
    const links = await pg.handle.db.select().from(t.agentSkills).where(eq(t.agentSkills.skillId, s.id));
    expect(links).toHaveLength(0);
    const snaps = await pg.handle.db.select().from(t.skillVersions).where(eq(t.skillVersions.skillId, s.id));
    expect(snaps).toHaveLength(0);
    const agentSkills = (await app.inject({ method: 'GET', url: `/agents/${agentIds[0]}` })).json();
    expect(agentSkills.skill_count).toBe(0);
  });

  it('POST /skills/import/preview parses and never inserts', async () => {
    const before = await skillRowCount();
    const md = '---\nname: flaky-tests\ndescription: Flag flaky tests.\ntype: rubric\n---\nBody';
    const res = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'flaky-tests.md', content_base64: Buffer.from(md).toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'flaky-tests',
      type: 'rubric',
      body: 'Body',
      ignored_files: [],
    });

    const bad = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'x.exe', content_base64: 'aGk=' },
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('unsupported_file');

    expect(await skillRowCount()).toBe(before);
  });

  it('import preview accepts a ~900 KB file (route bodyLimit above the global 1 MB)', async () => {
    const md = `---\nname: big\ndescription: d\n---\n${'x'.repeat(900_000)}`;
    const res = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'big.md', content_base64: Buffer.from(md).toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().warnings.some((w: string) => w.includes('50000'))).toBe(true);
  });

  it('POST /skills/import/url refuses unsafe URLs before any request', async () => {
    const cases: [string, string][] = [
      ['not a url', 'invalid_url'],
      ['http://example.com/skill.md', 'url_not_allowed'],
      ['https://169.254.169.254/latest/meta-data', 'url_not_allowed'],
      ['https://10.0.0.1/skill.md', 'url_not_allowed'],
      ['https://[::ffff:10.0.0.1]/skill.md', 'url_not_allowed'],
      ['https://[::ffff:a9fe:a9fe]/latest/meta-data', 'url_not_allowed'],
      ['https://[64:ff9b::a00:1]/skill.md', 'url_not_allowed'],
      ['https://user:pw@example.com/skill.md', 'url_not_allowed'],
      ['ftp://example.com/skill.md', 'url_not_allowed'],
    ];
    for (const [url, code] of cases) {
      const res = await app.inject({ method: 'POST', url: '/skills/import/url', payload: { url } });
      expect(res.statusCode, url).toBe(422);
      expect(res.json().error.code, url).toBe(code);
    }
  });
});
