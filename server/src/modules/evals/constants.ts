/** Version of the rules in `scoring.domain.ts`; raise it when the same results score differently. */
export const SCORING_VERSION = 1;

/** Trials that run at the same time in all eval runs together (AC-27). */
export const MAX_PARALLEL_TRIALS = 4;

/** Known cost at which a run starts no new trial (AC-29). */
export const RUN_COST_LIMIT_USD = 1;

/** Failed trials one after another at which a run starts no new trial (AC-30). */
export const MAX_FAILURES_IN_A_ROW = 3;

/**
 * Longest wait for one call of the model. The timeout of the SDK ends when the response
 * starts, and a provider can then keep the connection open for good.
 */
export const MODEL_CALL_TIMEOUT_MS = 300_000;
