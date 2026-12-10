import type { IconName } from "@devdigest/ui";
import type { IntentRiskKind, IntentSourceStatus } from "@devdigest/shared";

/** Icon per risk-area kind. `@devdigest/ui` has no Package/Plug icon → Boxes/Link. */
export const RISK_ICONS: Record<IntentRiskKind, IconName> = {
  auth: "Lock",
  data: "Database",
  dependency: "Boxes",
  performance: "Gauge",
  security: "Shield",
  api: "Link",
  config: "Settings",
  other: "Tag",
};

/**
 * Colour per risk-area kind: warm for what can hurt users (security, auth, data),
 * cool for quality concerns, neutral for the rest. The icon and the label carry the
 * meaning; colour only makes the riskier chips stand out.
 */
export const RISK_TONES: Record<IntentRiskKind, { color: string; bg: string; border: string }> = {
  security: { color: "var(--crit)", bg: "var(--crit-bg)", border: "var(--crit)" },
  auth: { color: "var(--crit)", bg: "var(--crit-bg)", border: "var(--crit)" },
  data: { color: "var(--warn)", bg: "var(--warn-bg)", border: "var(--warn)" },
  dependency: { color: "var(--warn)", bg: "var(--warn-bg)", border: "var(--warn)" },
  performance: { color: "var(--info)", bg: "var(--info-bg)", border: "var(--info)" },
  api: { color: "var(--accent-text)", bg: "var(--accent-bg)", border: "var(--accent)" },
  config: { color: "var(--text-secondary)", bg: "transparent", border: "var(--border-strong)" },
  other: { color: "var(--text-secondary)", bg: "transparent", border: "var(--border-strong)" },
};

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

export const SETTINGS_KEYS_HREF = "/settings/api-keys";
export const SETTINGS_MODELS_HREF = "/settings/models";
