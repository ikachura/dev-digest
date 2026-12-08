/* UrlPanel — the "Import from URL" tab of the Add Skill modal: a URL and an
   optional skill name; "Import from URL" makes the server fetch that one
   markdown file (https, or http on localhost) and parse it into a preview
   (never writes), shown by ImportPreview. Saving is the modal's footer button. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, TextInput } from "@devdigest/ui";
import { useSkillErrorMessage } from "../../../../useSkillErrorMessage";
import type { SkillMeta } from "../../../SkillFields";
import type { UrlDraft } from "../../hooks/useUrlDraft";
import { ImportPreview } from "../ImportPreview";
import { s } from "./styles";

export function UrlPanel({
  draft,
  nameError,
  onMeta,
}: {
  draft: UrlDraft;
  nameError: string | null;
  onMeta: (patch: Partial<SkillMeta>) => void;
}) {
  const t = useTranslations("skills");
  const errorMessage = useSkillErrorMessage();
  const { data, meta, preview } = draft;
  const fetched = !!(data && meta);
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      draft.fetchUrl();
    }
  };

  return (
    <div style={s.wrap}>
      {/* Once fetched, the tab is just the skill form (ImportPreview); "Change" brings this back. */}
      {!fetched && (
        <>
          <div style={s.muted}>{t("add.hint.url")}</div>
          <div style={s.fields} onKeyDown={onEnter}>
            <FormField label={t("add.url.label")} required>
              <TextInput
                value={draft.url}
                onChange={draft.setUrl}
                placeholder={t("add.url.placeholder")}
                aria-label={t("add.url.label")}
                mono
              />
            </FormField>
            <FormField label={t("add.url.nameLabel")}>
              <TextInput
                value={draft.name}
                onChange={draft.setName}
                placeholder={t("add.url.namePlaceholder")}
                aria-label={t("add.url.nameLabel")}
                mono
              />
            </FormField>
          </div>
          <div style={s.actions}>
            <Button
              kind="primary"
              icon="Globe"
              full
              loading={preview.isPending}
              onClick={draft.fetchUrl}
              disabled={!draft.url.trim() || preview.isPending}
            >
              {preview.isPending ? t("add.url.fetching") : t("add.url.fetch")}
            </Button>
          </div>
        </>
      )}
      {preview.error && (
        <div role="alert" style={s.error}>
          {errorMessage(preview.error)}
        </div>
      )}
      {fetched && (
        <ImportPreview
          data={data}
          meta={meta}
          nameError={nameError}
          onMeta={onMeta}
          onChange={draft.clear}
          testId="import-body-url"
        />
      )}
    </div>
  );
}
