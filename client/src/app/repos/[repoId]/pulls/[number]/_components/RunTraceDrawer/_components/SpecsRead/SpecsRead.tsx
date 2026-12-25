/* SpecsRead — the "Specs read" value of a run trace: what was sent, in prompt
   order, with sizes, and apart from it the attached documents left out. Traces
   stored before SPEC-01 carry only the paths. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import { s } from "../../styles";

export function SpecsRead({
  paths,
  documents,
}: {
  paths: RunTrace["specs_read"];
  documents: RunTrace["context_documents"];
}) {
  const t = useTranslations("runs.trace");

  if (!documents) {
    return (
      <div style={s.specsWrap}>
        {paths.length === 0 ? (
          <span style={s.specsNone}>{t("config.none")}</span>
        ) : (
          paths.map((path, i) => (
            <span key={i} className="mono" style={s.spec}>
              {path}
            </span>
          ))
        )}
      </div>
    );
  }

  return (
    <div style={s.specsColumn}>
      {documents.read.length === 0 ? (
        <span style={s.specsNone}>{t("config.none")}</span>
      ) : (
        <ul style={s.specList} aria-label={t("config.specsRead")}>
          {documents.read.map((doc) => (
            <li key={doc.ref} style={s.specItem}>
              <span className="mono" style={s.spec}>
                {doc.ref}
              </span>
              <span style={s.specMeta}>{t("specs.tokens", { count: doc.tokens })}</span>
              {doc.cut && <span style={s.specMark}>{t("specs.cut")}</span>}
            </li>
          ))}
        </ul>
      )}
      {documents.skipped.length > 0 && (
        <>
          <span style={s.specMeta}>{t("specs.skipped")}</span>
          <ul style={s.specList} aria-label={t("specs.skipped")}>
            {documents.skipped.map((doc) => (
              <li key={doc.path} style={s.specItem}>
                <span className="mono" style={s.spec}>
                  {doc.path}
                </span>
                <span style={s.specMark}>{t(`specs.reasons.${doc.reason}`)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
