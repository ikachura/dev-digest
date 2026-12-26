import React from "react";
import { formatUsd } from "@/lib/format";

interface CostValueProps {
  /** null = unknown, shown as "—". */
  value: number | null;
  /** The amount contains an estimated part: prefix "~". */
  estimated: boolean;
}

export function CostValue({ value, estimated }: CostValueProps) {
  return <span className="tnum">{formatUsd(value, { estimated })}</span>;
}
