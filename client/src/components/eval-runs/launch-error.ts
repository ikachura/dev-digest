import type { EvalLaunchRefusal } from "@devdigest/shared";
import { ApiError } from "@/lib/api";

const REFUSALS: readonly EvalLaunchRefusal[] = ["no_cases", "run_in_progress", "no_api_key"];

/** Why the API refused a launch (409 `eval_run_refused`); null for any other error. */
export function refusalOf(err: unknown): EvalLaunchRefusal | null {
  if (!(err instanceof ApiError) || err.code !== "eval_run_refused") return null;
  const reason = (err.details as { reason?: unknown } | undefined)?.reason;
  return REFUSALS.find((r) => r === reason) ?? null;
}
