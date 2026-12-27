import { AppError } from '../../../platform/errors.js';

const UNIQUE_VIOLATION = '23505';

/** Field of a driver error. Newer drizzle versions wrap that error and keep it in `cause`. */
function driverField(err: unknown, field: string): string | undefined {
  for (const candidate of [err, (err as { cause?: unknown } | null)?.cause]) {
    if (typeof candidate !== 'object' || candidate === null) continue;
    const value: unknown = Reflect.get(candidate, field);
    if (typeof value === 'string') return value;
  }
  return undefined;
}

/** @param index name of the unique index */
export function isUniqueViolation(err: unknown, index: string): boolean {
  return (
    driverField(err, 'code') === UNIQUE_VIOLATION && driverField(err, 'constraint_name') === index
  );
}

/**
 * The same failure without the query and its values: newer drizzle versions put them into the
 * message, and prompts, skill texts and diffs must not reach the logs.
 */
export function withoutValues(err: unknown): Error {
  if (err instanceof AppError) return err;
  const code = driverField(err, 'code');
  if (code) return new Error(`Database error ${code}`);
  return err instanceof Error && err.cause === undefined ? err : new Error('Database error');
}
