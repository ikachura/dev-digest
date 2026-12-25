import type { IconName } from "@devdigest/ui";
import type { IntentRiskKind } from "@devdigest/shared";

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

/** Length of a commit hash in the text. */
export const SHORT_SHA = 7;

export const SETTINGS_KEYS_HREF = "/settings/api-keys";
export const SETTINGS_MODELS_HREF = "/settings/models";
