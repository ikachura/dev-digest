/** Read a File as base64 (no `data:` prefix) for SkillImportRequest.content_base64. */
export function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("read_failed"));
    reader.onload = () => {
      const url = String(reader.result ?? "");
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });
}

/** True when the file name ends with one of the given extensions. */
export function hasExt(fileName: string, exts: readonly string[]): boolean {
  const lower = fileName.toLowerCase();
  return exts.some((ext) => lower.endsWith(ext));
}
