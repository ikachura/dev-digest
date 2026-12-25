"use client";

import React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { periodSearch, readPeriod, type PeriodChoice } from "../period";

/** The period of the statistics, kept in the page address; other parameters stay. */
export function usePeriod(): { choice: PeriodChoice; setChoice: (choice: PeriodChoice) => void } {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const choice = React.useMemo(() => readPeriod(new URLSearchParams(search)), [search]);

  const setChoice = (next: PeriodChoice) => {
    const params = new URLSearchParams(search);
    params.delete("from");
    params.delete("to");
    new URLSearchParams(periodSearch(next)).forEach((value, key) => params.set(key, value));
    router.replace(`${pathname}?${params}`, { scroll: false });
  };

  return { choice, setChoice };
}
