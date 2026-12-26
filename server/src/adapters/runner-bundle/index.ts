import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { WORKFLOW_CHECK_TIMEOUT_MS } from '../../modules/ci/constants.js';

/**
 * The built CI runner (`agent-runner/dist/index.js`): the file that Export to CI puts
 * into a repository. It also checks an edited workflow, because it holds the real YAML
 * parser and the server has none (SPEC-09, plan D2 and D4).
 */
export interface RunnerBundle {
  /** Null when the runner has not been built. */
  read(): Promise<{ contents: string; size: number } | null>;
  /** `reason: null` = the bundle could not check: broken, or built before the command existed. */
  checkWorkflow(text: string): Promise<{ ok: true } | { ok: false; reason: string | null }>;
}

const BUNDLE = fileURLToPath(
  new URL('../../../../agent-runner/dist/index.js', import.meta.url),
);
const MAX_REASON = 500;
/** Exit code of `check-workflow` for a refused text. */
const REFUSED = 2;

export class NodeRunnerBundle implements RunnerBundle {
  constructor(
    private readonly path = BUNDLE,
    private readonly timeoutMs = WORKFLOW_CHECK_TIMEOUT_MS,
  ) {}

  async read(): Promise<{ contents: string; size: number } | null> {
    try {
      const bytes = await readFile(this.path);
      return { contents: bytes.toString('utf8'), size: bytes.length };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  checkWorkflow(text: string): Promise<{ ok: true } | { ok: false; reason: string | null }> {
    return new Promise((resolve) => {
      // No environment: the check must not see the keys of the server.
      const child = spawn(process.execPath, [this.path, 'check-workflow'], {
        env: {},
        stdio: ['pipe', 'pipe', 'ignore'],
        timeout: this.timeoutMs,
        killSignal: 'SIGKILL',
      });
      let out = '';
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        if (out.length < MAX_REASON) out += chunk;
      });
      child.on('error', () => resolve({ ok: false, reason: null }));
      child.on('close', (code) => {
        if (code === 0) return resolve({ ok: true });
        const reason = code === REFUSED ? out.slice(0, MAX_REASON).trim() : '';
        resolve({ ok: false, reason: reason || null });
      });
      child.stdin.on('error', () => {}); // a child that ended early; its exit code decides
      child.stdin.end(text);
    });
  }
}
