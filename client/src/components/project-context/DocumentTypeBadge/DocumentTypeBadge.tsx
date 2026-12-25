/* DocumentTypeBadge — a document's type (its search folder) as a coloured badge.
   The type is a folder name from the server, shown as it is. */
import React from "react";
import { Badge } from "@devdigest/ui";
import { DEFAULT_COLORS, TYPE_COLORS } from "./constants";

export function DocumentTypeBadge({ type, style }: { type: string; style?: React.CSSProperties }) {
  const c = TYPE_COLORS.get(type) ?? DEFAULT_COLORS;
  return (
    <Badge color={c.color} bg={c.bg} style={style}>
      {type}
    </Badge>
  );
}
