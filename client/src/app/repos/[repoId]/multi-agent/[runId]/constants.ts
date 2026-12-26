export const VIEWS = ["columns", "tabs"] as const;
export type View = (typeof VIEWS)[number];
