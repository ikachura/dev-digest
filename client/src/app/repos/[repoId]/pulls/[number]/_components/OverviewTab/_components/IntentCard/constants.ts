import type { IconName } from "@devdigest/ui";
import type { IntentSourceStatus } from "@devdigest/shared";

/** Icon + colour token per source status (icon and label are always shown together). */
export const SOURCE_STATUS_ICONS: Record<IntentSourceStatus, { icon: IconName; color: string }> = {
  used: { icon: "CheckCircle", color: "var(--ok)" },
  truncated: { icon: "Slash", color: "var(--warn)" },
  not_found: { icon: "XCircle", color: "var(--text-muted)" },
  not_fetched: { icon: "EyeOff", color: "var(--text-muted)" },
  error: { icon: "AlertTriangle", color: "var(--crit)" },
};

/** Colour + background per confidence tone. */
export const TONE_COLORS = {
  ok: { color: "var(--ok)", bg: "var(--ok-bg)" },
  warn: { color: "var(--warn)", bg: "var(--warn-bg)" },
  danger: { color: "var(--crit)", bg: "var(--crit-bg)" },
} as const;

/** Sort order of sources in the list: what fed the model first. */
export const SOURCE_STATUS_ORDER: Record<IntentSourceStatus, number> = {
  used: 0,
  truncated: 1,
  not_found: 2,
  not_fetched: 3,
  error: 4,
};
