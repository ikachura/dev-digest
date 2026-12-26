/**
 * An error whose text the runner wrote itself, so it may be printed in the job log.
 * Texts of GitHub, OpenRouter and the parsers can hold a secret or foreign text and
 * never go into it: only what failed, plus `errorKind`.
 */
export class RunnerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RunnerError';
  }
}

/** HTTP status, system code or class of a foreign error, without its message. */
export function errorKind(err: unknown): string {
  const e = (err ?? {}) as { status?: unknown; code?: unknown; cause?: { code?: unknown } };
  if (Number.isInteger(e.status)) return `HTTP ${e.status}`;
  for (const code of [e.code, e.cause?.code]) {
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(code)) return code;
  }
  const name = err instanceof Error ? err.constructor.name : '';
  return /^[A-Za-z]{1,40}$/.test(name) ? name : 'unknown error';
}
