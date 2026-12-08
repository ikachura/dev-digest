/* SkillTypeBadge — a skill's type as a coloured badge. The label is passed in
   (children) so each feature keeps its own i18n namespace. */
import React from "react";
import { Badge } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import { TYPE_COLORS } from "./constants";

export function SkillTypeBadge({
  type,
  children,
  style,
}: {
  type: SkillType;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  const c = TYPE_COLORS[type];
  return (
    <Badge color={c.color} bg={c.bg} style={style}>
      {children}
    </Badge>
  );
}
