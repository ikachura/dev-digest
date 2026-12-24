import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../src/db/client.js';
import { JobRunner } from '../src/platform/jobs.js';

/** JobRunner failures with a stubbed `jobs` table: no Postgres. */
function makeRunner() {
  const updates: Record<string, unknown>[] = [];
  const db = {
    insert: () => ({ values: () => ({ returning: async () => [{ id: 'job-1' }] }) }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        updates.push(values);
        return { where: async () => undefined };
      },
    }),
  } as unknown as Db;
  const jobs = new JobRunner(db, { retries: 0 });
  jobs.register('boom', async () => {
    throw new Error('index exploded');
  });
  return { jobs, updates };
}

describe('JobRunner — failing job', () => {
  const unhandled = vi.fn();
  let original: NodeJS.UnhandledRejectionListener[];

  beforeEach(() => {
    unhandled.mockClear();
    // Take over from vitest's own listener so the assertion decides.
    original = process.listeners('unhandledRejection');
    process.removeAllListeners('unhandledRejection');
    process.on('unhandledRejection', unhandled);
  });
  afterEach(() => {
    process.removeAllListeners('unhandledRejection');
    for (const listener of original) process.on('unhandledRejection', listener);
    vi.restoreAllMocks();
  });

  it('logs the failure and causes no unhandled rejection when `done` is ignored', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { jobs, updates } = makeRunner();

    const { id } = await jobs.enqueue('ws', 'boom', {});
    await jobs.onIdle();
    await new Promise((resolve) => setTimeout(resolve, 10)); // rejections are reported after a tick

    expect(id).toBe('job-1');
    expect(unhandled).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toContain('boom job job-1 failed');
    expect(updates.at(-1)).toMatchObject({ status: 'failed', error: 'index exploded' });
  });

  it('still rejects for a caller that awaits `done`', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { jobs } = makeRunner();
    const { done } = await jobs.enqueue('ws', 'boom', {});
    await expect(done).rejects.toThrow('index exploded');
  });
});
