/* useFileDraft — the "From file" tab's state: the picked .md / .zip, the
   server's parse preview (never writes) and the editable name / description / type. */
"use client";

import React from "react";
import { useImportSkillPreview } from "../../../../../lib/hooks/skills";
import { MAX_IMPORT_BYTES } from "../../../constants";
import type { SkillMeta } from "../../SkillFields";
import { IMPORT_EXTS } from "../constants";
import { hasExt, readFileAsBase64 } from "../helpers";

/** Client-side file problems, before anything is uploaded. */
export type LocalFileError = "file_too_large" | "read_failed" | "wrong_kind";

export function useFileDraft() {
  const preview = useImportSkillPreview();
  const [fileName, setFileName] = React.useState<string | null>(null);
  const [localError, setLocalError] = React.useState<LocalFileError | null>(null);
  const [meta, setMeta] = React.useState<SkillMeta | null>(null);

  const pick = async (file: File | undefined) => {
    preview.reset();
    setMeta(null);
    setLocalError(null);
    if (!file) return;
    setFileName(file.name);
    if (!hasExt(file.name, IMPORT_EXTS)) return setLocalError("wrong_kind");
    // The import route caps the body; reject big files before encoding them.
    if (file.size > MAX_IMPORT_BYTES) return setLocalError("file_too_large");
    let content_base64: string;
    try {
      content_base64 = await readFileAsBase64(file);
    } catch {
      return setLocalError("read_failed");
    }
    preview.mutate(
      { filename: file.name, content_base64 },
      { onSuccess: (p) => setMeta({ name: p.name, description: p.description, type: p.type }) },
    );
  };

  /** Back to the drop zone ("Change" in the preview). */
  const clear = () => {
    preview.reset();
    setMeta(null);
    setLocalError(null);
    setFileName(null);
  };

  const data = preview.data;
  /** What would be saved, once a file was parsed. */
  const input = meta && data ? { ...meta, body: data.body } : null;
  return { preview, data, fileName, localError, meta, setMeta, pick, clear, input };
}

export type FileDraft = ReturnType<typeof useFileDraft>;
