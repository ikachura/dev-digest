import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { SecretsProvider, SecretKey } from '@devdigest/shared';

/**
 * LocalSecretsProvider — writable MVP secrets backend.
 *
 * Reads stored overrides from a JSON file on disk (BYO keys entered via the
 * UI), falling back to process.env when a key has not been set. Writes persist
 * to the same file (mode 0600) so keys survive restarts. GITHUB_TOKEN is the
 * canonical key; GITHUB_PAT is still read as a fallback for back-compat.
 *
 * Stored values take precedence over env so a key entered in the UI wins.
 * Swap for a VaultSecretsProvider later without touching call sites.
 */
export class LocalSecretsProvider implements SecretsProvider {
  private cache: Record<string, string> | null = null;

  constructor(
    private readonly filePath: string,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  private async load(): Promise<Record<string, string>> {
    if (this.cache) return this.cache;
    let data: Record<string, string> = {};
    try {
      const parsed = JSON.parse(await readFile(this.filePath, 'utf8'));
      if (parsed && typeof parsed === 'object') data = parsed as Record<string, string>;
    } catch {
      // Missing or unreadable file → no stored overrides yet.
    }
    this.cache = data;
    return data;
  }

  async get(key: SecretKey): Promise<string | undefined> {
    const stored = (await this.load())[key as string];
    if (stored) return stored;
    if (key === 'GITHUB_TOKEN') return this.env.GITHUB_TOKEN ?? this.env.GITHUB_PAT;
    return this.env[key as string];
  }

  async set(key: SecretKey, value: string): Promise<void> {
    const data = await this.load();
    data[key as string] = value;
    const dir = dirname(this.filePath);
    // A directory created here gets 0700. `mode` is ignored for an existing one,
    // so tighten the app's own `~/.devdigest` explicitly — but never chmod a
    // user-chosen parent such as $HOME.
    const created = await mkdir(dir, { recursive: true, mode: 0o700 });
    if (!created && basename(dir) === '.devdigest') await chmod(dir, 0o700);
    // Atomic replace: write a temp file in the SAME directory (rename is only
    // atomic within one filesystem), then rename over the target — a crash
    // mid-write never leaves a truncated secrets.json behind.
    const tmp = join(dir, `.${basename(this.filePath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
    try {
      // 'wx': the temp name must not exist (never follow/overwrite a planted path).
      await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
      // `mode` is masked by umask: enforce it. rename() keeps the mode, so the
      // final secrets.json is 0600 too.
      await chmod(tmp, 0o600);
      await rename(tmp, this.filePath);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
  }
}
