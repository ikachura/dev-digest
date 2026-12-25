interface TypeColors {
  color: string;
  bg: string;
}

/** Colours of the default search folders. A Map: folder names are free text ("constructor"). */
export const TYPE_COLORS: ReadonlyMap<string, TypeColors> = new Map([
  ["specs", { color: "var(--info)", bg: "var(--info-bg)" }],
  ["docs", { color: "var(--ok)", bg: "var(--ok-bg)" }],
  ["insights", { color: "var(--warn)", bg: "var(--warn-bg)" }],
]);

/** Folders set by the server's environment variable. */
export const DEFAULT_COLORS: TypeColors = {
  color: "var(--text-secondary)",
  bg: "color-mix(in srgb, var(--text-secondary) 14%, transparent)",
};
