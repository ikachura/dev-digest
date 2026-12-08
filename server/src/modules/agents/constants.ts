/** Constants for the agents module. */

/** Initial config version recorded for a newly-created agent. */
export const INITIAL_AGENT_VERSION = 1;

/** Stable API error codes of the agents module. */
export const AgentErrorCode = {
  /** A skill whose body trips the prompt-injection check cannot be linked. */
  skillUnsafe: 'skill_unsafe',
} as const;

/** Default agent description when none is supplied on insert. */
export const DEFAULT_AGENT_DESCRIPTION = '';
