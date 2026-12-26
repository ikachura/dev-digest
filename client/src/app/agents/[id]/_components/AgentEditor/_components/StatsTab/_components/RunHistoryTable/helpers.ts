import type { AgentStats } from "@devdigest/shared";

/** Tokens in and out together; "—" when either is unknown (failed and cancelled runs). */
export function formatTokens({ tokens_in, tokens_out }: AgentStats["history"][number]): string {
  return tokens_in === null || tokens_out === null ? "—" : String(tokens_in + tokens_out);
}
