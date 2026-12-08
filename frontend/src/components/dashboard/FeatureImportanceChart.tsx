"use client";

import { motion } from "motion/react";
import { valueEase } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { Group } from "@/components/workbench";

interface Feature {
  name: string;
  value: number;
}

interface FeatureImportanceChartProps {
  /** Accessible name of the list (the visible title belongs to the surrounding Section). */
  label?: string;
  features: Feature[];
  maxItems?: number;
  /** Bare list for the inspector (fixed ~270 px wide): no box, narrower label column. */
  compact?: boolean;
  className?: string;
}

/**
 * What drives the model. All-positive importances (the usual mean |SHAP|) are one
 * blue series with no legend; signed values diverge from a centre line, red for
 * raises and blue for lowers, with a legend (colour is never the only cue:
 * every bar also prints its signed value).
 */
export function FeatureImportanceChart({
  label = "What drives the model",
  features,
  maxItems = 8,
  compact,
  className,
}: FeatureImportanceChartProps) {
  const sorted = [...features].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, maxItems);
  const maxAbs = Math.max(...sorted.map((f) => Math.abs(f.value)), 1e-9);
  const signed = sorted.some((f) => f.value < 0);

  const list = sorted.length > 0 ? (
    <ul className={compact ? "space-y-2" : "space-y-2.5"} aria-label={label}>
      {sorted.map((f, i) => {
        const frac = Math.abs(f.value) / maxAbs;
        const color = !signed ? "var(--viz-series-1)" : f.value >= 0 ? "var(--viz-div-neg)" : "var(--viz-div-pos)";
        const name = f.name.replace(/_/g, " ");
        const val = `${signed && f.value >= 0 ? "+" : ""}${f.value.toFixed(3)}`;
        return (
          <li
            key={f.name}
            className={cn(
              "grid items-center gap-3",
              compact ? "grid-cols-[minmax(0,6rem)_minmax(0,1fr)_3rem] gap-2" : "grid-cols-[minmax(0,7rem)_minmax(0,1fr)_3.5rem] @xl:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_3.5rem]"
            )}
          >
            <span className={cn("truncate text-foreground", compact ? "text-subhead" : "text-callout")} title={name}>
              {name}
            </span>
            <span className={cn("relative", compact ? "h-4" : "h-5")}>
              {signed && <span className="absolute inset-y-0 left-1/2 w-px bg-[var(--viz-grid)]" aria-hidden="true" />}
              <motion.span
                className="absolute inset-y-[3px] rounded-[4px]"
                style={{
                  background: color,
                  width: `${frac * (signed ? 50 : 100)}%`,
                  ...(!signed
                    ? { left: 0, transformOrigin: "left" }
                    : f.value >= 0
                      ? { left: "50%", transformOrigin: "left" }
                      : { right: "50%", transformOrigin: "right" }),
                }}
                initial={{ scaleX: 0 }}
                whileInView={{ scaleX: 1 }}
                viewport={{ once: true }}
                transition={{ ...valueEase, delay: i * 0.04 }}
              />
            </span>
            <span className="text-right text-subhead tabular-nums text-muted-foreground">{val}</span>
          </li>
        );
      })}
    </ul>
  ) : (
    <p className={cn("text-muted-foreground", compact ? "text-subhead" : "py-8 text-center text-callout")}>No feature importance yet.</p>
  );

  const legend = signed && (
    <div className="mb-3 flex items-center gap-3 text-subhead text-muted-foreground" aria-hidden="true">
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--viz-div-neg)" }} />
        Raises
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--viz-div-pos)" }} />
        Lowers
      </span>
    </div>
  );

  if (compact) {
    return (
      <div className={className}>
        {legend}
        {list}
      </div>
    );
  }
  return (
    <Group padded className={className}>
      {legend}
      {list}
    </Group>
  );
}
