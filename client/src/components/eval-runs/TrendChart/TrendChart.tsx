/* TrendChart — recall, precision and grounding pass rate of the `done` runs, oldest
   first, from 0 to 100%. A missing value is a gap, and no line crosses a break between
   runs that cannot be compared. Hover and focus of a run open the same tooltip. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { EvalTrendPoint } from "@devdigest/shared";
import { formatMoment } from "@/lib/period";
import { METRICS } from "../constants";
import { formatPercent } from "../format";
import { HEIGHT, PAD, TICKS, breaksOf, linePartsOf, xOf, yOf } from "./geometry";
import { LOOKS } from "./looks";
import { Marker } from "./Marker";
import { PointTooltip } from "./PointTooltip";
import { useWidth } from "./useWidth";
import { s } from "./styles";

const INITIAL_WIDTH = 720;
const DAY = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });

export function TrendChart({ points }: { points: EvalTrendPoint[] }) {
  const t = useTranslations("evalRuns");
  const titleId = React.useId();
  const tooltipId = React.useId();
  const { ref, width } = useWidth(INITIAL_WIDTH);
  const [openId, setOpenId] = React.useState<string | null>(null);
  const isOpen = openId !== null;

  // On window: a tooltip opened by the pointer has no focus of its own.
  React.useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  if (points.length === 0) return null;

  const at = (index: number) => xOf(index, points.length, width);
  const step = points.length > 1 ? at(1) - at(0) : 80;
  const breaks = breaksOf(points, width);
  const openIndex = points.findIndex((point) => point.run_id === openId);
  const openPoint = points[openIndex];

  return (
    <section aria-labelledby={titleId}>
      <SectionLabel icon="TrendingUp">
        <span id={titleId}>{t("chart.title")}</span>
      </SectionLabel>
      <div style={s.card}>
        <ul aria-label={t("chart.legend")} style={s.legend}>
          {METRICS.map((metric) => (
            <li key={metric} style={s.legendItem}>
              <svg aria-hidden width={34} height={12}>
                <path d="M1 6H33" style={s.line(LOOKS[metric])} />
                <Marker metric={metric} x={17} y={6} />
              </svg>
              {t(`metrics.${metric}`)}
            </li>
          ))}
        </ul>
        <div ref={ref} style={s.plot} onMouseLeave={() => setOpenId(null)}>
          <svg role="group" aria-labelledby={titleId} width={width} height={HEIGHT} style={s.svg}>
            {TICKS.map((tick) => (
              <g key={tick} aria-hidden>
                <line x1={PAD.left} x2={width - PAD.right} y1={yOf(tick)} y2={yOf(tick)} style={s.grid} />
                <text x={PAD.left - 8} y={yOf(tick) + 4} textAnchor="end" style={s.axis}>
                  {`${tick * 100}%`}
                </text>
              </g>
            ))}
            <g aria-hidden>
              <text x={at(0)} y={HEIGHT - 8} textAnchor={points.length > 1 ? "start" : "middle"} style={s.axis}>
                {DAY.format(new Date(points[0]!.ran_at))}
              </text>
              {points.length > 1 && (
                <text x={at(points.length - 1)} y={HEIGHT - 8} textAnchor="end" style={s.axis}>
                  {DAY.format(new Date(points[points.length - 1]!.ran_at))}
                </text>
              )}
            </g>
            {breaks.map(({ index, mark, x }) => (
              <g key={index} aria-hidden data-break={mark}>
                <line x1={x} x2={x} y1={PAD.top - 6} y2={HEIGHT - PAD.bottom} style={s.breakLine} />
                <text x={x} y={PAD.top - 11} textAnchor="middle" style={s.breakMark}>
                  {mark}
                </text>
              </g>
            ))}
            {METRICS.map((metric) => (
              <g key={metric} aria-hidden data-metric={metric}>
                {linePartsOf(points, metric, width).map((part) => (
                  <path
                    key={part[0]!.index}
                    data-runs={part.length}
                    d={part.map((dot, i) => `${i ? "L" : "M"}${dot.x.toFixed(1)} ${dot.y.toFixed(1)}`).join("")}
                    style={s.line(LOOKS[metric])}
                  />
                ))}
              </g>
            ))}
            {points.map((point, index) => (
              <g
                key={point.run_id}
                role="img"
                tabIndex={0}
                aria-label={`${formatMoment(point.ran_at)}. ${METRICS.map(
                  (metric) => `${t(`metrics.${metric}`)}: ${formatPercent(point[metric])}`,
                ).join(". ")}`}
                aria-describedby={openId === point.run_id ? tooltipId : undefined}
                onFocus={() => setOpenId(point.run_id)}
                onBlur={() => setOpenId((id) => (id === point.run_id ? null : id))}
                onMouseEnter={() => setOpenId(point.run_id)}
                onClick={() => setOpenId(point.run_id)}
              >
                {/* The whole column of the run reacts, not only its dots. */}
                <rect
                  x={at(index) - step / 2}
                  y={PAD.top}
                  width={step}
                  height={HEIGHT - PAD.top - PAD.bottom}
                  style={s.column}
                />
                {openId === point.run_id && (
                  <line x1={at(index)} x2={at(index)} y1={PAD.top} y2={HEIGHT - PAD.bottom} style={s.cursor} />
                )}
                {METRICS.map((metric) => {
                  const value = point[metric];
                  return value === null ? null : <Marker key={metric} metric={metric} x={at(index)} y={yOf(value)} />;
                })}
              </g>
            ))}
          </svg>
          {openPoint && <PointTooltip id={tooltipId} point={openPoint} x={at(openIndex)} width={width} />}
        </div>
        {breaks.length > 0 && (
          <ul aria-label={t("chart.breaks")} style={s.breaks}>
            {breaks.map(({ index, mark, why }) => (
              <li key={index}>
                {t(`chart.break.${why}`, {
                  mark,
                  when: formatMoment(points[index]!.ran_at),
                  from: points[index - 1]!.dataset_version,
                  to: points[index]!.dataset_version,
                })}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
