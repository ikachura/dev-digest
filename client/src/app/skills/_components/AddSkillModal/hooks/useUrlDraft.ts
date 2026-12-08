/* useUrlDraft — the "Import from URL" tab's state: URL + optional name, the
   server-side fetch + parse preview (never writes) and the editable fields. */
"use client";

import React from "react";
import { useImportSkillUrl } from "../../../../../lib/hooks/skills";
import type { SkillMeta } from "../../SkillFields";

export function useUrlDraft() {
  const preview = useImportSkillUrl();
  const [url, setUrl] = React.useState("");
  const [name, setName] = React.useState("");
  const [meta, setMeta] = React.useState<SkillMeta | null>(null);

  const fetchUrl = () => {
    if (!url.trim() || preview.isPending) return;
    setMeta(null);
    preview.mutate(
      { url: url.trim(), ...(name.trim() ? { name: name.trim() } : {}) },
      { onSuccess: (p) => setMeta({ name: p.name, description: p.description, type: p.type }) },
    );
  };

  /** Back to the URL form ("Change" in the preview); the URL is kept for a re-fetch. */
  const clear = () => {
    preview.reset();
    setMeta(null);
  };

  const data = preview.data;
  /** What would be saved, once the URL was fetched and parsed. */
  const input = meta && data ? { ...meta, body: data.body } : null;
  return { preview, data, url, setUrl, name, setName, meta, setMeta, fetchUrl, clear, input };
}

export type UrlDraft = ReturnType<typeof useUrlDraft>;
