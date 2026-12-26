import React from "react";
import { Badge } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { RunStatusLabel } from "@/components/agent-metrics";
import { useColumnLabels } from "../../useColumnLabels";

export function StatusBadge({ column }: { column: AgentColumn }) {
  const { status } = useColumnLabels();
  if (column.status !== "running") return <RunStatusLabel status={column.status} />;
  return (
    <Badge dot color="var(--warn)" bg="var(--warn-bg)">
      {status(column)}
    </Badge>
  );
}
