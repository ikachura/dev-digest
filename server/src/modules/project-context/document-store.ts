import { readdir, stat } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { join } from 'node:path';
import PQueue from 'p-queue';
import { readContainedFileResult, type ContainedReadResult } from '../../platform/contained-read.js';
import { readCloneHead } from '../repo-intel/service.js';
import { isUnsafeSkillBody } from '../skills/injection.domain.js';
import { MAX_DOCUMENT_BYTES, READ_CONCURRENCY } from './constants.js';
import { comparePaths, documentType, isExcludedFolder } from './documents.domain.js';
import type { FoundDocument, TokenCounter } from './types.js';

/** What is known about a document's text without keeping the text. */
export interface TextFacts {
  /** Nothing but whitespace: there is nothing to send. */
  empty: boolean;
  suspicious: boolean;
  tokens: number;
}

interface CachedFacts extends Partial<TextFacts> {
  mtimeMs: number;
  size: number;
}

/**
 * The documents of a local clone. The clone is untrusted input: symlinks are
 * never listed and every read is contained in the clone (AC-4).
 *
 * A path from a request or from the DB is only ever looked up in `scan`, so what
 * can be read is exactly what can be listed.
 */
export class DocumentStore {
  private readonly reads = new PQueue({ concurrency: READ_CONCURRENCY });
  /** Clone folder → path → facts. Scanning and counting a text is the slow part. */
  private readonly cache = new Map<string, Map<string, CachedFacts>>();

  constructor(
    private readonly folders: readonly string[],
    private readonly counter: () => TokenCounter,
  ) {}

  /** True when `root` is a git checkout that is safe to run git in. */
  async hasClone(root: string | null): Promise<boolean> {
    return root !== null && (await readCloneHead(root)) !== null;
  }

  /** Every document of the clone by path, in path order. Reads no text. */
  async scan(root: string): Promise<Map<string, FoundDocument>> {
    const found: FoundDocument[] = [];
    await this.walk(root, '', found);
    const documents = new Map(found.sort(comparePaths).map((d) => [d.path, d]));

    const facts = this.cache.get(root);
    if (facts) for (const path of facts.keys()) if (!documents.has(path)) facts.delete(path);
    return documents;
  }

  private async walk(root: string, folder: string, found: FoundDocument[]): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await readdir(join(root, folder), { withFileTypes: true });
    } catch {
      return; // unreadable folder: its files are not documents, the rest still is
    }
    for (const entry of entries) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      // `isDirectory` and `isFile` are false for a symlink, so it is never followed.
      if (entry.isDirectory()) {
        if (!isExcludedFolder(entry.name)) await this.walk(root, path, found);
        continue;
      }
      if (!entry.isFile()) continue;
      const type = documentType(path, this.folders);
      if (type === null) continue;
      try {
        const info = await stat(join(root, path));
        found.push({ path, type, size: info.size, mtimeMs: info.mtimeMs });
      } catch {
        // gone since readdir
      }
    }
  }

  /**
   * The text of a document. One with a NUL character (UTF-16 or a binary file) is
   * unreadable: it is not text for the model, and Postgres cannot store it in a trace.
   */
  async read(root: string, path: string): Promise<ContainedReadResult> {
    const result = (await this.reads.add(() =>
      readContainedFileResult(root, path, { maxBytes: MAX_DOCUMENT_BYTES }),
    )) as ContainedReadResult;
    return result.ok && result.text.includes('\u0000') ? { ok: false, reason: 'unreadable' } : result;
  }

  /** Whether the text looks like an injection attempt. False when it cannot be read. */
  async isSuspicious(root: string, document: FoundDocument): Promise<boolean> {
    const cached = this.cached(root, document);
    if (cached.suspicious === undefined) {
      const result = await this.read(root, document.path);
      if (!result.ok) return false;
      cached.suspicious = isUnsafeSkillBody(result.text);
    }
    return cached.suspicious;
  }

  /** All facts of a document, or why its text cannot be read. */
  async facts(
    root: string,
    document: FoundDocument,
  ): Promise<{ ok: true; facts: TextFacts } | Extract<ContainedReadResult, { ok: false }>> {
    const cached = this.cached(root, document);
    if (cached.tokens === undefined || cached.empty === undefined || cached.suspicious === undefined) {
      const result = await this.read(root, document.path);
      if (!result.ok) return result;
      cached.suspicious ??= isUnsafeSkillBody(result.text);
      cached.empty = result.text.trim() === '';
      cached.tokens = cached.empty ? 0 : this.counter().count(result.text);
    }
    const { empty, suspicious, tokens } = cached;
    return { ok: true, facts: { empty, suspicious, tokens } };
  }

  /** The cache entry of this version of the file; a changed file starts a new one. */
  private cached(root: string, document: FoundDocument): CachedFacts {
    let facts = this.cache.get(root);
    if (!facts) this.cache.set(root, (facts = new Map()));
    let entry = facts.get(document.path);
    if (entry?.mtimeMs !== document.mtimeMs || entry.size !== document.size) {
      entry = { mtimeMs: document.mtimeMs, size: document.size };
      facts.set(document.path, entry);
    }
    return entry;
  }
}
