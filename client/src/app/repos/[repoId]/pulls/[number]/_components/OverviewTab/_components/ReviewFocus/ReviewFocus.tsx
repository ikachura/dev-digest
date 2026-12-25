/* ReviewFocus — places of the PR Brief to read first (SPEC-03): `file:line` with a
   reason, linked to Files changed. A `map` file is a caller in the default branch:
   its line means nothing in the diff of the PR, so its link has no line. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Card, SectionLabel } from "@devdigest/ui";
import type { BriefFocusItem } from "@devdigest/shared";
import { diffTargetHref } from "../../../../helpers";
import { SHORT_SHA } from "../../constants";
import { s as shared } from "../../styles";
import { s } from "./styles";

interface ReviewFocusProps {
  items: readonly BriefFocusItem[];
  /** The list is empty because no file or line of the model's items could be confirmed. */
  leftOut: boolean;
  /** Commit of the default branch the lines of `map` files belong to. */
  indexedSha: string | null;
  prPath: string;
}

export function ReviewFocus({ items, leftOut, indexedSha, prPath }: ReviewFocusProps) {
  const t = useTranslations("brief.focus");
  return (
    <section aria-label={t("title")}>
      <Card>
        <SectionLabel icon="ListChecks">
          <span style={s.heading}>
            {t("title")}
            {items.length > 0 && (
              <Badge color="var(--accent-text)" bg="var(--accent-bg)">
                {items.length}
              </Badge>
            )}
          </span>
        </SectionLabel>
        {items.length === 0 ? (
          <p style={s.empty}>{leftOut ? t("leftOut") : t("none")}</p>
        ) : (
          <ul style={s.list}>
            {items.map(({ file, line, reason, source }) => (
              <li key={`${file}:${line}`} style={s.item}>
                <Link
                  href={diffTargetHref(prPath, file, source === "pr" ? line : undefined)}
                  scroll={false}
                  className="mono"
                  style={shared.fileLink}
                >
                  {`${file}:${line}`}
                </Link>
                {source === "map" && (
                  <Badge>
                    {indexedSha
                      ? t("defaultBranchAt", { sha: indexedSha.slice(0, SHORT_SHA) })
                      : t("defaultBranch")}
                  </Badge>
                )}
                <span style={s.reason}>{reason}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
