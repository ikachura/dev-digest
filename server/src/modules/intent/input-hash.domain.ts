import { createHash } from 'node:crypto';
import { INTENT_PROMPT_VERSION } from './constants.js';

/**
 * Intent cache key. Pure and dependency-light on purpose: `db/seed.ts` imports it,
 * and the e2e CI job seeds before reviewer-core's dependencies are installed.
 */

export interface IntentHashInput {
  title: string;
  body: string | null | undefined;
  branch: string | null | undefined;
  headSha: string | null | undefined;
  links: string[];
}

/**
 * The cache key (D2): sha256 over INTENT_PROMPT_VERSION, title, body, branch,
 * head SHA and the sorted link refs. DB data only — no source fetches.
 */
export function computeIntentInputHash(input: IntentHashInput): string {
  const payload = JSON.stringify([
    INTENT_PROMPT_VERSION,
    input.title,
    input.body ?? '',
    input.branch ?? '',
    input.headSha ?? '',
    [...input.links].sort(),
  ]);
  return createHash('sha256').update(payload).digest('hex');
}
