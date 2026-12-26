import type { CiExportResult } from "@devdigest/shared";
import { WORKFLOW_MAX_BYTES } from "./constants";

export function isWorkflowTooLarge(workflow: string | null): boolean {
  return workflow !== null && new TextEncoder().encode(workflow).length > WORKFLOW_MAX_BYTES;
}

/** The server's PR address becomes a link only when it leads to GitHub. */
export function isGithubUrl(url: string): boolean {
  return url.startsWith("https://github.com/");
}

export function downloadZip({ name, base64 }: NonNullable<CiExportResult["zip"]>): void {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
