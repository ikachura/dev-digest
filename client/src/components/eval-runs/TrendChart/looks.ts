import type { EvalMetric } from "@devdigest/shared";

/** Each line has its own colour, dash and dot shape. The colours are the first three of the
    colour-blind checked list in agent-metrics/DonutList/constants.ts. */
export const LOOKS: Record<EvalMetric, { color: string; dash?: string; shape: "circle" | "square" | "triangle" }> = {
  recall: { color: "light-dark(#257de0, #338ced)", shape: "circle" },
  precision: { color: "light-dark(#f47230, #e76624)", dash: "7 4", shape: "square" },
  citation_accuracy: { color: "light-dark(#00b894, #00a888)", dash: "2 4", shape: "triangle" },
};
