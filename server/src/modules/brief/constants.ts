/** PR Brief rules (specs/SPEC-03-pr-brief.md). */

/** All messages of one generation together, by the server's token counter. */
export const BRIEF_TOKEN_LIMIT = 8000;

export const BRIEF_SCHEMA_NAME = 'PrBrief';
export const BRIEF_PROMPT_FILE = 'brief.system.md';
/** One answer per generation: an invalid one is never sent back for repair (AC-9). */
export const BRIEF_LLM = { maxTokens: 8000, temperature: 0.2, maxRetries: 0 } as const;

export const BRIEF_RATE_LIMIT = { max: 5, timeWindow: '1 minute' } as const;

/** Most items of a saved brief (AC-16, AC-18). */
export const RISKS_LIMIT = 5;
export const RISK_FILES_LIMIT = 3;
export const REVIEW_FOCUS_LIMIT = 5;

/** Stands in the texts for a file or a line that could not be confirmed (AC-19). */
export const UNVERIFIED_REFERENCE = '[unverified reference]';
