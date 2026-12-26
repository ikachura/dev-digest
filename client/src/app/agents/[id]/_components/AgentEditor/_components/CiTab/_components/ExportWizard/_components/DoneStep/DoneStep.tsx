/* DoneStep — what the export gave, and the secret the workflow needs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { CiExportResult } from "@devdigest/shared";
import { SECRET_NAME } from "../../constants";
import { isGithubUrl } from "@/lib/github-urls";
import { s } from "../../styles";

export function DoneStep({ repo, result }: { repo: string; result: CiExportResult }) {
  const t = useTranslations("ciExport.done");
  const { status, pr_url: prUrl } = result;
  return (
    <div style={s.column}>
      <p style={{ ...s.text, ...s.strong }}>{/* Up to date with an address: the files are in an export PR that is still open. */}
        {t(status === "up_to_date" && prUrl ? "openPrUpToDate" : status, { repo })}</p>
      {prUrl &&
        (isGithubUrl(prUrl) ? (
          <a href={prUrl} target="_blank" rel="noopener noreferrer" style={{ ...s.text, ...s.link }}>
            {t("openPr")}
          </a>
        ) : (
          <p style={s.text}>{prUrl}</p>
        ))}
      <div style={s.box}>{t.rich("secret", { key: () => <code className="mono">{SECRET_NAME}</code> })}</div>
    </div>
  );
}
