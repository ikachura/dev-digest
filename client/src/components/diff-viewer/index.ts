/* diff-viewer — unified-diff viewer with optional inline GitHub comments and
   review findings. Public surface: the DiffViewer component, the DiffCommentApi
   and DiffFindingApi contracts, and the finding-anchoring helpers. */
export { DiffViewer } from "./DiffViewer";
export type { DiffTarget } from "./helpers";
export type { DiffCommentApi } from "./comments";
export type { DiffFindingApi, OpenAllSignal } from "./findings";
export { findingAnchorKey, partitionFindings, topSeverity } from "./findings";
