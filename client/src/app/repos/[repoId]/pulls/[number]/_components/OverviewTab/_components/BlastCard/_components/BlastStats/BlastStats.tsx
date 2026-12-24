/* BlastStats — "2 symbols · 14 callers · 3 endpoints · 1 cron" across the PR. */
import { useTranslations } from "next-intl";
import { Icon, type IconName } from "@devdigest/ui";
import type { BlastTotals } from "@devdigest/shared";
import { s } from "../../styles";

const STATS: readonly { key: keyof BlastTotals; icon: IconName }[] = [
  { key: "symbols", icon: "Code" },
  { key: "callers", icon: "CornerDownRight" },
  { key: "endpoints", icon: "Globe" },
  { key: "crons", icon: "Clock" },
];

export function BlastStats({ totals }: { totals: BlastTotals }) {
  const t = useTranslations("blast");
  return (
    <ul aria-label={t("statsLabel")} style={s.stats}>
      {STATS.map(({ key, icon }) => {
        const I = Icon[icon];
        return (
          <li key={key} style={s.stat}>
            <I size={14} aria-hidden style={s.statIcon} />
            <span className="tnum" style={s.statValue}>
              {totals[key]}
            </span>{" "}
            {t(`stat.${key}`, { count: totals[key] })}
          </li>
        );
      })}
    </ul>
  );
}
