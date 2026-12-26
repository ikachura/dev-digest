import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { CiExportPreview, CommitFilesPayload } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import {
  MockAuthProvider,
  MockGitHubClient,
  MockSecretsProvider,
  type MockGitHubOptions,
} from '../src/adapters/mocks.js';
import type { RunnerBundle } from '../src/adapters/runner-bundle/index.js';
import ciRoutes from '../src/modules/ci/routes.js';
import { listZipEntries, readZipEntry } from '../src/modules/skills/zip.js';
import * as t from '../src/db/schema.js';

/** SPEC-09: the wizard's three routes, with GitHub and the built runner mocked. */

const d = (await dockerAvailable()) ? describe : describe.skip;
const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

const REPO = 'acme/api';
const WRITES = ['commitFiles', 'openPullRequest'];
const http = (status: number, message: string) => Object.assign(new Error(message), { status });

d('Export to CI (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let ws: string;
  let otherWs: string;
  let agent: string;
  let skill: string;

  // Changed by the tests; the app reads them on every call.
  let github: MockGitHubClient;
  let runner: string | null;
  let check: Awaited<ReturnType<RunnerBundle['checkWorkflow']>>;
  let checkedTexts: string[];

  const db = () => pg.handle.db;
  const mock = (opts: MockGitHubOptions = {}) => {
    github = new MockGitHubClient({ repository: { id: 5, default_branch: 'trunk' }, ...opts });
  };
  const calls = (method?: string) =>
    github.calls.map((c) => c.method).filter((m) => !method || m === method);
  const writes = () => calls().filter((m) => WRITES.includes(m));
  const saved = () =>
    db().select().from(t.ciInstallations).where(eq(t.ciInstallations.workspaceId, ws));

  const preview = async (id = agent, query = `repo=${REPO}&triggers=opened,synchronize&post_as=none`) =>
    app.inject({ method: 'GET', url: `/agents/${id}/ci-export?${query}` });
  async function shown(id = agent): Promise<CiExportPreview> {
    const res = await preview(id);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }
  async function install(over: Record<string, unknown> = {}, id = agent) {
    const fingerprint = over.fingerprint ?? (await shown(id)).fingerprint;
    return app.inject({
      method: 'POST',
      url: `/agents/${id}/export-ci`,
      payload: {
        repo: REPO,
        action: 'open_pr',
        post_as: 'none',
        triggers: ['opened', 'synchronize'],
        workflow: null,
        ...over,
        fingerprint,
      },
    });
  }
  async function addAgent(name: string, provider: 'openrouter' | 'openai' = 'openrouter') {
    const [row] = await db()
      .insert(t.agents)
      .values({ workspaceId: ws, name, provider, model: 'm', systemPrompt: `Prompt of ${name}` })
      .returning();
    return row!.id;
  }

  beforeAll(async () => {
    pg = await startPg();
    const [own, other] = await db()
      .insert(t.workspaces)
      .values([{ name: 'own' }, { name: 'other' }])
      .returning();
    ws = own!.id;
    otherWs = other!.id;
    await db().insert(t.repos).values([
      { workspaceId: ws, owner: 'acme', name: 'api', fullName: REPO },
      { workspaceId: otherWs, owner: 'acme', name: 'foreign', fullName: 'acme/foreign' },
    ]);
    const skills = await db()
      .insert(t.skills)
      .values(
        ['Rules', 'Rules', 'Off'].map((name, i) => ({
          workspaceId: ws,
          name,
          description: '',
          type: 'custom' as const,
          source: 'manual' as const,
          body: `Body ${i}`,
          enabled: name !== 'Off',
        })),
      )
      .returning();
    skill = skills[0]!.id;
    agent = await addAgent('Main reviewer');
    await db().insert(t.agentSkills).values(skills.map((s, order) => ({ agentId: agent, skillId: s.id, order })));

    const runnerBundle: RunnerBundle = {
      read: async () => (runner === null ? null : { contents: runner, size: Buffer.byteLength(runner) }),
      checkWorkflow: async (text) => {
        checkedTexts.push(text);
        return check;
      },
    };
    app = await buildApp({
      config: config(),
      db: db(),
      overrides: {
        secrets: new MockSecretsProvider(),
        auth: new MockAuthProvider(undefined, { id: ws, name: 'own' }),
        github: new Proxy({} as MockGitHubClient, {
          get: (_target, key) => {
            const value = Reflect.get(github, key) as unknown;
            return typeof value === 'function' ? value.bind(github) : value;
          },
        }),
        runnerBundle,
      },
    });
    if (!app.hasRoute({ method: 'GET', url: '/ci-runs' })) await app.register(ciRoutes);
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });
  beforeEach(async () => {
    mock();
    runner = '// runner ї';
    check = { ok: true };
    checkedTexts = [];
    await db().delete(t.ciInstallations);
  });

  describe('preview', () => {
    it('AC-4, AC-5: the files in order with their content, the runner by name and size, no GitHub call', async () => {
      const res = await shown();
      expect(res.files.map((f) => [f.path, f.editable])).toEqual([
        ['.devdigest/agents/main-reviewer.yaml', false],
        ['.devdigest/skills/rules.md', false],
        ['.devdigest/skills/rules-2.md', false],
        ['.devdigest/memory.jsonl', false],
        ['.github/workflows/devdigest-review.yml', true],
      ]);
      expect(res.files[0]!.contents).toContain(agent);
      expect(res.files[1]!.contents).toBe('### Rules\nBody 0');
      expect(res.files[2]!.contents).toBe('### Rules\nBody 1');
      expect(res.files[4]!.contents).toContain('types: [opened, synchronize, edited]');
      expect(res.files[4]!.contents).toContain('DEVDIGEST_POST_AS: "none"');
      expect(res.runner).toEqual({ path: '.devdigest/runner/index.mjs', size: 12 });
      expect(res.replaces).toBeNull();
      expect(github.calls).toEqual([]);
    });

    it('AC-15: without a built runner → null and the command', async () => {
      runner = null;
      expect(await shown()).toMatchObject({ runner: null, build_command: 'cd agent-runner && npm run build' });
    });

    it('AC-3: names the agent of the latest export when it is another one', async () => {
      const second = await addAgent('Second reviewer');
      expect((await install({ action: 'files' })).statusCode).toBe(200);
      expect((await shown(second)).replaces).toBe('Main reviewer');
      expect((await shown()).replaces).toBeNull();
      expect((await install({ action: 'files' }, second)).statusCode).toBe(200);
      expect((await shown()).replaces).toBe('Second reviewer');
      expect((await shown(second)).replaces).toBeNull();
    });

    it('AC-2: another provider → 409, also for the export', async () => {
      const openai = await addAgent('OpenAI reviewer', 'openai');
      const res = await preview(openai);
      expect([res.statusCode, res.json().error.code]).toEqual([409, 'ci_provider_unsupported']);
      const sent = await install({ fingerprint: 'x' }, openai);
      expect([sent.statusCode, sent.json().error.code]).toEqual([409, 'ci_provider_unsupported']);
      expect(github.calls).toEqual([]);
    });

    it('an unknown agent or repository, and one of another workspace → 404; a bad query → 422', async () => {
      const [foreign] = await db()
        .insert(t.agents)
        .values({ workspaceId: otherWs, name: 'F', provider: 'openrouter', model: 'm', systemPrompt: '' })
        .returning();
      expect((await preview(foreign!.id)).statusCode).toBe(404);
      expect((await install({ fingerprint: 'x' }, foreign!.id)).statusCode).toBe(404);
      for (const repo of ['acme/none', 'acme/foreign']) {
        expect((await preview(agent, `repo=${repo}&triggers=opened&post_as=none`)).statusCode).toBe(404);
        expect((await install({ fingerprint: 'x', repo })).statusCode).toBe(404);
        const secret = await app.inject({ method: 'GET', url: `/agents/${agent}/ci-secret?repo=${repo}` });
        expect(secret.statusCode).toBe(404);
      }
      for (const query of ['triggers=opened&post_as=none', `repo=${REPO}&triggers=&post_as=none`, `repo=${REPO}&triggers=push&post_as=none`]) {
        expect((await preview(agent, query)).statusCode, query).toBe(422);
      }
      expect(github.calls).toEqual([]);
    });
  });

  it('AC-9: the state of the secret; only its name is asked', async () => {
    for (const status of ['ready', 'not_set', 'cant_check'] as const) {
      mock({ secretStatus: status });
      const res = await app.inject({ method: 'GET', url: `/agents/${agent}/ci-secret?repo=${REPO}` });
      expect(res.json()).toEqual({ status });
      expect(github.calls).toEqual([
        { method: 'actionsSecretStatus', args: [{ owner: 'acme', name: 'api' }, 'OPENROUTER_API_KEY'] },
      ]);
    }
  });

  describe('install', () => {
    it('AC-11, AC-18: one commit, a PR to the real default branch, and the installation', async () => {
      const before = await shown();
      const res = await install({ fingerprint: before.fingerprint });
      expect(res.json()).toEqual({ status: 'pr', pr_url: 'https://github.com/mock/mock/pull/1', zip: null });
      expect(calls()).toEqual(['getRepository', 'findOpenPr', 'commitFiles', 'openPullRequest']);
      expect(github.committed[0]).toMatchObject({ branch: 'devdigest/ci', base: 'trunk', start_from_base: true });
      expect(github.committed[0]!.files).toEqual([
        ...before.files.map(({ path, contents }) => ({ path, contents })),
        { path: '.devdigest/runner/index.mjs', contents: runner },
      ]);
      expect(github.openedPrs[0]).toMatchObject({ title: 'Add DevDigest CI review', head: 'devdigest/ci', base: 'trunk' });
      expect(github.openedPrs[0]!.body).toContain('OPENROUTER_API_KEY');
      expect(await saved()).toEqual([
        expect.objectContaining({
          agentId: agent,
          repo: REPO,
          githubRepoId: 5,
          targetType: 'gha',
          agentVersion: 1,
          triggers: ['opened', 'synchronize'],
          postAs: 'none',
          prUrl: 'https://github.com/mock/mock/pull/1',
        }),
      ]);
    });

    it('AC-12: an open PR gets the commit and no second PR; one installation with new values', async () => {
      await install();
      const [first] = await saved();
      const res = await install({ triggers: ['reopened'], post_as: 'pr_comment' });
      expect(res.json().status).toBe('pr');
      expect(github.committed.map((c) => c.start_from_base)).toEqual([true, false]);
      expect(calls('openPullRequest')).toHaveLength(1);
      const rows = await saved();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: first!.id, triggers: ['reopened'], postAs: 'pr_comment' });
      expect(rows[0]!.installedAt.getTime()).toBeGreaterThan(first!.installedAt.getTime());
    });

    it('AC-17: nothing changed → up to date, no PR, the installation is saved', async () => {
      mock({ commit: { branch: 'devdigest/ci', changed: false } });
      expect((await install()).json()).toEqual({ status: 'up_to_date', pr_url: null, zip: null });
      expect(calls('openPullRequest')).toEqual([]);
      expect(await saved()).toHaveLength(1);
    });

    it('AC-12, AC-17: the open PR already has the files → up to date with its link, which is kept', async () => {
      await install();
      const url = 'https://github.com/acme/api/pull/9';
      mock({ foundPr: { url, base: 'trunk' }, commit: { branch: 'devdigest/ci', changed: false } });
      expect((await install()).json()).toEqual({ status: 'up_to_date', pr_url: url, zip: null });
      expect(calls('openPullRequest')).toEqual([]);
      expect(await saved()).toEqual([expect.objectContaining({ prUrl: url })]);
    });

    it('AC-13: the zip has the paths and texts of the commit, and writes nothing to GitHub', async () => {
      const workflow = `${(await shown()).files.at(-1)!.contents}# edited ї\n`;
      await install({ workflow });
      const committed = (github.committed[0] as CommitFilesPayload).files;
      expect(committed.find((f) => f.path.endsWith('.yml'))!.contents).toBe(workflow);
      expect(checkedTexts).toEqual([workflow]);

      mock({ repository: { id: 5, default_branch: 'devdigest/ci' } });
      const res = (await install({ workflow, action: 'files' })).json();
      expect(res).toMatchObject({ status: 'zip', pr_url: null, zip: { name: 'devdigest-ci-main-reviewer.zip' } });
      expect(calls()).toEqual(['getRepository']);
      const zip = Buffer.from(res.zip.base64, 'base64');
      expect(
        listZipEntries(zip).map((e) => ({ path: e.name, contents: readZipEntry(zip, e).toString('utf8') })),
      ).toEqual(committed);
    });

    it('AC-14: a changed skill or a rebuilt runner after the preview → 409, nothing written', async () => {
      const { fingerprint } = await shown();
      runner = '// rebuilt';
      const rebuilt = await install({ fingerprint });
      expect([rebuilt.statusCode, rebuilt.json().error.code]).toEqual([409, 'ci_preview_outdated']);
      runner = '// runner ї';
      await db().update(t.skills).set({ body: 'Edited' }).where(eq(t.skills.id, skill));
      const edited = await install({ fingerprint });
      await db().update(t.skills).set({ body: 'Body 0' }).where(eq(t.skills.id, skill));
      expect([edited.statusCode, edited.json().error.code]).toEqual([409, 'ci_preview_outdated']);
      expect(github.calls).toEqual([]);
      expect(await saved()).toEqual([]);
      expect((await install({ fingerprint })).statusCode).toBe(200);
    });

    it('AC-41: a rebuilt runner alone is no update, a changed skill is', async () => {
      await install();
      const updateAvailable = async () => {
        const res = await app.inject({ method: 'GET', url: `/ci-runs?agent_id=${agent}` });
        return res.json().installations[0].update_available;
      };
      runner = '// rebuilt';
      expect(await updateAvailable()).toBe(false);
      await db().update(t.skills).set({ body: 'Edited' }).where(eq(t.skills.id, skill));
      expect(await updateAvailable()).toBe(true);
      await db().update(t.skills).set({ body: 'Body 0' }).where(eq(t.skills.id, skill));
    });

    it('AC-15: a runner that is missing or cannot check the workflow → 409 with the command', async () => {
      runner = null;
      const missing = await install();
      runner = '// old';
      check = { ok: false, reason: null };
      const old = await install();
      for (const res of [missing, old]) {
        expect([res.statusCode, res.json().error.code]).toEqual([409, 'ci_runner_not_built']);
        expect(res.json().error.message).toContain('cd agent-runner && npm run build');
      }
      expect(checkedTexts).toHaveLength(1); // the generated workflow is checked too
      expect(github.calls).toEqual([]);
    });

    it('AC-6: a refused workflow → 422 with the reason; one above 64 KB does not reach the check', async () => {
      check = { ok: false, reason: 'pull_request_target is not allowed' };
      const res = await install({ workflow: 'on: pull_request_target' });
      expect([res.statusCode, res.json().error]).toEqual([
        422,
        { code: 'ci_workflow_invalid', message: 'pull_request_target is not allowed' },
      ]);
      checkedTexts = [];
      expect((await install({ workflow: 'x'.repeat(65 * 1024) })).statusCode).toBe(422);
      expect(checkedTexts).toEqual([]);
      expect(github.calls).toEqual([]);
      expect(await saved()).toEqual([]);
    });

    it('an edited workflow that names another agent, as after a rename → 422, nothing written', async () => {
      const workflow = (await shown()).files.at(-1)!.contents;
      await db().update(t.agents).set({ name: 'Renamed' }).where(eq(t.agents.id, agent));
      const old = [await install({ workflow }), await install({ workflow, action: 'files' })];
      const reset = await install();
      await db().update(t.agents).set({ name: 'Main reviewer' }).where(eq(t.agents.id, agent));
      for (const res of old) {
        expect([res.statusCode, res.json().error.code]).toEqual([422, 'ci_workflow_invalid']);
        expect(res.json().error.message).toMatch(/"renamed".*Reset the workflow/);
      }
      expect(reset.statusCode).toBe(200);
      expect(calls('getRepository')).toHaveLength(1);
    });

    it('D6: the export branch is the default one, or its PR goes elsewhere → 409, no writes', async () => {
      mock({ repository: { id: 5, default_branch: 'devdigest/ci' } });
      const isDefault = await install();
      expect([isDefault.statusCode, isDefault.json().error.code]).toEqual([409, 'ci_export_branch']);
      expect(writes()).toEqual([]);

      mock({ foundPr: { url: 'https://github.com/acme/api/pull/9', base: 'release' } });
      const elsewhere = await install();
      expect([elsewhere.statusCode, elsewhere.json().error.code]).toEqual([409, 'ci_export_branch']);
      expect(elsewhere.json().error.message).toContain('https://github.com/acme/api/pull/9');
      expect(writes()).toEqual([]);
      expect(await saved()).toEqual([]);
    });

    it('AC-16, AC-18: a refusal of GitHub at any step → 502 with the reason, the installation as it was', async () => {
      const cases: [MockGitHubOptions, string][] = [
        [{ repository: http(404, 'Not Found') }, 'github_rights'],
        [{ commit: http(403, 'Resource not accessible') }, 'github_rights'],
        [{ foundPr: http(401, 'Bad credentials') }, 'github_rights'],
        [{ openPr: http(422, 'Validation Failed') }, 'github_error'],
        [{ commit: new Error('Operation timed out after 120000ms') }, 'github_error'],
      ];
      for (const existing of [false, true]) {
        if (existing) {
          mock();
          await install();
        }
        const before = await saved();
        for (const [opts, code] of cases) {
          mock(opts);
          const res = await install({ triggers: ['reopened'] });
          const error = Object.values(opts)[0] as Error;
          expect([res.statusCode, res.json().error.code]).toEqual([502, code]);
          expect(res.json().error.message).toContain(error.message);
        }
        expect(await saved()).toEqual(before);
      }
    });
  });
});
