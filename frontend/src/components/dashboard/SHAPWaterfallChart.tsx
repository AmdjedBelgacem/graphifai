"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Group, Metric, MetricStrip } from "@/components/workbench";

interface Contribution {
  feature: string;
  value: number | null;
  shap_value: number;
  abs_shap: number;
  input_value?: number | string | null;
}

interface SHAPWaterfallChartProps {
  base_value: number;
  contributions: Contribution[];
  prediction: number;
  className?: string;
}

/* Raises the prediction: red; lowers it: blue (the diverging chart colours). Arrows and signs carry it too. */
const UP = "var(--viz-div-neg)";
const DOWN = "var(--viz-div-pos)";

function formatNum(n: number) {
  if (Math.abs(n) >= 10000) return n.toExponential(2);
  if (Math.abs(n) >= 1000) return n.toFixed(0);
  if (Math.abs(n) >= 1) return n.toFixed(2);
  return n.toFixed(4);
}

function formatInputValue(v: number | string | null | undefined): string {
  if (v === undefined || v === null) return "—";
  if (typeof v === "number") {
    if (Math.abs(v) >= 1000) return v.toFixed(0);
    if (Math.abs(v) >= 1) return v.toFixed(2);
    return v.toFixed(4);
  }
  return String(v).length > 20 ? String(v).slice(0, 20) + "..." : String(v);
}

/**
 * One prediction, step by step: from the base value, each column pushes it up or down.
 * Self-contained: a MetricStrip (base → prediction) over one Group with the drivers and the steps.
 */
export function SHAPWaterfallChart({
  base_value,
  contributions,
  prediction,
  className,
}: SHAPWaterfallChartProps) {
  const sorted = [...contributions].sort((a, b) => Math.abs(b.shap_value) - Math.abs(a.shap_value));
  const maxAbs = Math.max(...sorted.map((c) => Math.abs(c.shap_value)), 0.001);
  const fullRange = Math.max(Math.abs(prediction - base_value), maxAbs);
  const topPositive = sorted.filter((c) => c.shap_value > 0).slice(0, 3);
  const topNegative = sorted.filter((c) => c.shap_value < 0).slice(0, 3);
  const change = prediction - base_value;

  let runningTotal = base_value;

  return (
    <div className={cn("min-w-0 space-y-3", className)}>
      <MetricStrip className="grid-cols-1 @md:grid-cols-3 @2xl:grid-cols-3">
        <Metric label="Base value" value={formatNum(base_value)} />
        <Metric
          label="Change"
          value={
            <span className="inline-flex items-center gap-1" style={{ color: change >= 0 ? UP : DOWN }}>
              {change >= 0 ? <ArrowUp className="h-4 w-4" aria-hidden /> : <ArrowDown className="h-4 w-4" aria-hidden />}
              {change >= 0 ? "+" : ""}{formatNum(change)}
            </span>
          }
          detail={change >= 0 ? "pushed up" : "pushed down"}
        />
        <Metric label="Prediction" value={formatNum(prediction)} detail={`${sorted.length} features`} />
      </MetricStrip>

      <Group>
        {(topPositive.length > 0 || topNegative.length > 0) && (
          <div className="grid gap-4 px-4 py-3 hairline-b @xl:grid-cols-2">
            {[
              { list: topPositive, title: "Top drivers up", icon: ArrowUp, color: UP },
              { list: topNegative, title: "Top drivers down", icon: ArrowDown, color: DOWN },
            ].map(({ list, title, icon: Icon, color }) =>
              list.length > 0 ? (
                <div key={title}>
                  <p className="mb-1 flex items-center gap-1 text-subhead font-medium text-foreground">
                    <Icon className="h-3.5 w-3.5" style={{ color }} aria-hidden />
                    {title}
                  </p>
                  {list.map((c) => (
                    <div key={c.feature} className="flex justify-between gap-2 py-0.5 text-subhead">
                      <span className="truncate text-muted-foreground">{c.feature.replace(/_/g, " ")}</span>
                      <span className="shrink-0 tabular-nums text-foreground">
                        {c.shap_value > 0 ? "+" : ""}{formatNum(c.shap_value)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : <div key={title} />
            )}
          </div>
        )}

        <div className="min-w-0 overflow-x-auto">
          <div className="min-w-[480px] px-4 py-3">
            <div className="mb-1 flex items-center text-subhead font-medium text-muted-foreground">
              <span className="w-1/4">Feature</span>
              <span className="w-1/6 pr-2 text-right">Input</span>
              <span className="w-2/5">Contribution</span>
              <span className="w-1/5 text-right">Running</span>
            </div>

            <div className="flex h-8 items-center hairline-b">
              <span className="w-1/4 text-subhead text-muted-foreground">Base value</span>
              <span className="w-1/6" />
              <span className="w-2/5" />
              <span className="w-1/5 text-right text-subhead tabular-nums text-muted-foreground">{formatNum(base_value)}</span>
            </div>

            {sorted.map((c) => {
              const isPositive = c.shap_value >= 0;
              const barWidthPct = Math.max((Math.abs(c.shap_value) / fullRange) * 100, 1);
              runningTotal = runningTotal + c.shap_value;
              const color = isPositive ? UP : DOWN;
              return (
                <div key={c.feature} className="flex h-8 items-center">
                  <span className="w-1/4 truncate pr-2 text-subhead font-medium text-foreground" title={c.feature}>
                    {c.feature.replace(/_/g, " ")}
                  </span>
                  <span className="w-1/6 truncate pr-2 text-right text-subhead tabular-nums text-muted-foreground">
                    {formatInputValue(c.input_value)}
                  </span>
                  <span className="flex h-6 w-2/5 items-center">
                    <span className="relative flex h-5 w-full items-center">
                      <span className="absolute inset-y-0 left-1/2 w-px bg-[var(--viz-grid)]" aria-hidden />
                      <span
                        className={cn("absolute top-0.5 h-4", isPositive ? "left-1/2 rounded-r-[3px]" : "right-1/2 rounded-l-[3px]")}
                        style={{ width: `${Math.min(barWidthPct / 2, 48)}%`, background: color }}
                        aria-hidden
                      />
                    </span>
                    <span className="ml-1 w-16 shrink-0 text-right text-subhead tabular-nums text-foreground">
                      {isPositive ? "+" : ""}{formatNum(c.shap_value)}
                    </span>
                  </span>
                  <span className="w-1/5 text-right text-subhead tabular-nums text-muted-foreground">
                    {formatNum(runningTotal)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-subhead text-muted-foreground hairline-t">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-3 rounded-sm" style={{ background: UP }} aria-hidden />
            Increases prediction
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-3 rounded-sm" style={{ background: DOWN }} aria-hidden />
            Decreases prediction
          </span>
        </div>
      </Group>
    </div>
  );
}
