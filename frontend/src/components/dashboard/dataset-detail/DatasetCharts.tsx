"use client";

import { useState, useMemo } from "react";
import {
  BarChart, Bar, CartesianGrid, Line, LineChart, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";
import { Button } from "@/components/ui/button";
import { humanizeColumnName } from "@/lib/utils";
import { Eye, EyeOff } from "lucide-react";

/* Shape written by backend/app/services/charts.py */
export interface ChartData {
  type: string;
  title: string;
  data: Record<string, unknown>;
  options?: Record<string, unknown>;
}

interface MissingPattern { columns: string[]; rows: number; pct: number }

interface DatasetChartsProps {
  visualizations: ChartData[];
  missingPatterns?: MissingPattern[];
  totalRows?: number;
}

export const SERIES = "var(--viz-series-1)";
export const REFERENCE = "var(--viz-reference)";
export const AXIS = { fontSize: 10, fill: "hsl(var(--muted-foreground))" };
export const GRID = "hsl(var(--border))";
export const TOOLTIP = {
  contentStyle: { backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 11 },
  labelStyle: { color: "hsl(var(--muted-foreground))" },
  itemStyle: { color: "hsl(var(--foreground))" },
};

export function fmtNumber(v: number | null | undefined, digits = 3): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e6 || a < 1e-3)) return v.toExponential(2);
  return Number(v.toPrecision(digits)).toLocaleString();
}

/** Signed values: red (−1) → gray (0) → blue (+1). Magnitudes (0..1): gray → blue. */
export function cellColor(v: number | null, scale: string): string {
  if (v == null || !Number.isFinite(v)) return "transparent";
  const t = Math.min(1, Math.abs(v));
  const pole = scale === "diverging" && v < 0 ? "var(--viz-div-neg)" : "var(--viz-div-pos)";
  return `color-mix(in oklab, ${pole} ${Math.round(t * 100)}%, var(--viz-div-mid))`;
}

function rank(chart: ChartData): number {
  if (chart.type === "heatmap") return chart.options?.method === "co_missing" ? 5 : 0;
  if (chart.type === "line") return 1;
  if (chart.type === "histogram") return 2;
  if (chart.options?.kind === "missing") return 4;
  return 3;
}

function HistogramChart({ chart }: { chart: ChartData }) {
  const bins = chart.data.bins as number[];
  const counts = chart.data.counts as number[];
  if (!bins || !counts || bins.length < 2) return null;
  const data = counts.map((count, i) => ({ x: (bins[i] + bins[i + 1]) / 2, lo: bins[i], hi: bins[i + 1], count }));
  const median = chart.options?.median as number | undefined;
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 4 }} barCategoryGap={1}>
        <CartesianGrid stroke={GRID} strokeOpacity={0.4} vertical={false} />
        <XAxis dataKey="x" type="number" domain={[bins[0], bins[bins.length - 1]]} tick={AXIS} tickFormatter={(v) => fmtNumber(v)} />
        <YAxis tick={AXIS} allowDecimals={false} />
        <Tooltip {...TOOLTIP} formatter={(v: number) => [v.toLocaleString(), "Rows"]}
          labelFormatter={(_, p) => (p?.[0] ? `${fmtNumber(p[0].payload.lo)} – ${fmtNumber(p[0].payload.hi)}` : "")} />
        {median != null && <ReferenceLine x={median} stroke={REFERENCE} strokeDasharray="4 4"
          label={{ value: "median", position: "insideTopRight", style: AXIS }} />}
        <Bar dataKey="count" fill={SERIES} radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function BarChartViz({ chart }: { chart: ChartData }) {
  const labels = chart.data.labels as string[];
  const values = chart.data.values as number[];
  if (!labels || !values) return null;
  const unit = (chart.options?.unit as string) ?? "";
  const yLabel = (chart.options?.y_label as string) || "Rows";
  const data = labels.map((label, i) => ({ label: String(label), value: values[i] }));
  const angled = data.length > 6;
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
        <CartesianGrid stroke={GRID} strokeOpacity={0.4} vertical={false} />
        <XAxis dataKey="label" tick={AXIS} interval={0} angle={angled ? -40 : 0} textAnchor={angled ? "end" : "middle"}
          height={angled ? 60 : 24} tickFormatter={(v: string) => (v.length > 14 ? v.slice(0, 13) + "…" : v)} />
        <YAxis tick={AXIS} tickFormatter={(v) => `${fmtNumber(v)}${unit}`} />
        <Tooltip {...TOOLTIP} formatter={(v: number) => [`${fmtNumber(v)}${unit}`, yLabel]} />
        <Bar dataKey="value" fill={SERIES} radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function shortDate(iso: string, period?: string) {
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, period === "month"
    ? { month: "short", year: "numeric", timeZone: "UTC" }
    : { month: "short", day: "numeric", year: "2-digit", timeZone: "UTC" });
}

function DateLineChart({ chart }: { chart: ChartData }) {
  const dates = chart.data.dates as string[];
  const values = chart.data.values as number[];
  if (!dates || !values) return null;
  const period = chart.options?.period as string | undefined;
  const data = dates.map((d, i) => ({ date: d, value: values[i] }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
        <CartesianGrid stroke={GRID} strokeOpacity={0.4} vertical={false} />
        <XAxis dataKey="date" tick={AXIS} minTickGap={36} tickFormatter={(d) => shortDate(d, period)} />
        <YAxis tick={AXIS} allowDecimals={false} />
        <Tooltip {...TOOLTIP} labelFormatter={(d: string) => shortDate(d, period)} formatter={(v: number) => [v.toLocaleString(), "Rows"]} />
        <Line dataKey="value" stroke={SERIES} strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

const HEATMAP_NOTES: Record<string, string> = {
  pearson: "Straight-line relationship. Blue: rise together; red: one rises as the other falls; gray: none.",
  spearman: "Rank-based: also catches curved but steady relationships, and ignores outliers.",
  cramers_v: "0 = unrelated, 1 = one category determines the other. Bias-corrected.",
  co_missing: "Blue: these columns tend to be missing in the same rows.",
};

export function Heatmap({ columns, values, scale, method }: { columns: string[]; values: (number | null)[][]; scale: string; method?: string }) {
  const size = columns.length;
  const cell = Math.max(14, Math.min(36, Math.floor(300 / Math.max(size, 1))));
  const label = (c: string) => {
    const h = humanizeColumnName(c);
    return h.length > 10 ? h.slice(0, 9) + "…" : h;
  };
  const stops = scale === "diverging" ? [-1, -0.5, 0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="border-separate" style={{ borderSpacing: 2 }}>
          <thead>
            <tr>
              <th />
              {columns.map((c) => (
                <th key={c} className="font-normal text-[9px] text-muted-foreground align-bottom" title={c}>
                  <div style={{ width: cell, writingMode: "vertical-rl", transform: "rotate(180deg)", maxHeight: 80 }} className="truncate">{label(c)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {values.map((row, ri) => (
              <tr key={ri}>
                <th className="font-normal text-[9px] text-muted-foreground text-right pr-1 whitespace-nowrap" title={columns[ri]}>{label(columns[ri])}</th>
                {row.map((v, ci) => (
                  <td key={ci}
                    className="rounded-[3px] text-center align-middle"
                    style={{ width: cell, height: cell, background: v == null ? "hsl(var(--muted) / 0.4)" : cellColor(v, scale) }}
                    title={`${columns[ri]} × ${columns[ci]}: ${v == null ? "not defined" : v.toFixed(3)}`}
                  >
                    {size <= 7 && v != null && (
                      <span className="text-[9px] font-mono tabular-nums" style={{ color: "hsl(var(--foreground))" }}>
                        {v.toFixed(2)}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-1.5 mt-2" aria-hidden>
        {stops.map((s) => (
          <div key={s} className="flex flex-col items-center gap-0.5">
            <div className="h-2.5 w-7 rounded-sm" style={{ background: cellColor(s, scale) }} />
            <span className="text-[8px] text-muted-foreground tabular-nums">{s > 0 && scale === "diverging" ? `+${s}` : s}</span>
          </div>
        ))}
      </div>
      {method && HEATMAP_NOTES[method] && <p className="text-[10px] text-muted-foreground mt-1.5">{HEATMAP_NOTES[method]}</p>}
    </div>
  );
}

function MissingPatterns({ patterns, totalRows }: { patterns: MissingPattern[]; totalRows?: number }) {
  return (
    <div className="rounded-lg border border-border/30 bg-muted/10 p-3 md:col-span-2">
      <p className="text-[11px] font-semibold text-foreground">Missing-value patterns</p>
      <p className="text-[10px] text-muted-foreground mb-2">
        The most common combinations of columns missing in the same row{totalRows ? ` (of ${totalRows.toLocaleString()} rows)` : ""}.
        Columns that go missing together often share a cause.
      </p>
      <table className="w-full text-[11px]">
        <thead>
          <tr className="text-muted-foreground border-b border-border/40">
            <th className="text-left font-medium py-1">Missing together</th>
            <th className="text-right font-medium py-1">Rows</th>
            <th className="text-right font-medium py-1 w-40">Share</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/20">
          {patterns.map((p, i) => (
            <tr key={i}>
              <td className="py-1">{p.columns.map(humanizeColumnName).join(", ")}</td>
              <td className="py-1 text-right font-mono tabular-nums">{p.rows.toLocaleString()}</td>
              <td className="py-1">
                <div className="flex items-center justify-end gap-2">
                  <div className="h-1.5 w-24 rounded-full bg-muted overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, p.pct)}%`, background: SERIES }} />
                  </div>
                  <span className="font-mono tabular-nums w-12 text-right">{p.pct}%</span>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DatasetCharts({ visualizations, missingPatterns = [], totalRows }: DatasetChartsProps) {
  const [showAll, setShowAll] = useState(false);
  const sorted = useMemo(
    () => [...visualizations.filter((v) => v.type !== "empty")].sort((a, b) => rank(a) - rank(b)),
    [visualizations],
  );
  const visible = showAll ? sorted : sorted.slice(0, 8);
  const hiddenCount = sorted.length - 8;
  // Charts from before the analysis update carry hex colours and no column kinds.
  const outdated = sorted.length > 0 && !sorted.some((c) => c.options?.kind || c.options?.scale);

  return (
    <div className="p-4 space-y-3">
      {sorted.length === 0 ? (
        <div className="py-10 text-center">
          <Eye className="h-8 w-8 mx-auto text-muted-foreground/20 mb-2" />
          <p className="text-[11px] text-muted-foreground/60">No visualizations available yet.</p>
          <p className="text-[10px] text-muted-foreground/40 mt-1">Run dataset analysis to generate charts.</p>
        </div>
      ) : (
        <>
          {outdated && (
            <p className="text-[10px] text-muted-foreground rounded-md border border-border/40 bg-muted/20 px-3 py-2">
              These charts come from an older analysis. Re-run the analysis for signed and rank correlations,
              category associations, date timelines and missing-value patterns.
            </p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visible.map((chart, i) => (
              <div key={i} className="rounded-lg border border-border/30 bg-muted/10 p-3">
                <p className="text-[11px] font-semibold text-foreground mb-2">{chart.title}</p>
                {chart.type === "histogram" && <HistogramChart chart={chart} />}
                {chart.type === "bar" && <BarChartViz chart={chart} />}
                {chart.type === "line" && <DateLineChart chart={chart} />}
                {chart.type === "heatmap" && (
                  <Heatmap
                    columns={chart.data.columns as string[]}
                    values={chart.data.values as (number | null)[][]}
                    scale={(chart.options?.scale as string) ?? "diverging"}
                    method={chart.options?.method as string | undefined}
                  />
                )}
              </div>
            ))}
            {missingPatterns.length > 0 && <MissingPatterns patterns={missingPatterns} totalRows={totalRows} />}
          </div>
          {hiddenCount > 0 && (
            <div className="text-center">
              <Button variant="ghost" size="sm" className="h-7 text-[10px] text-muted-foreground" onClick={() => setShowAll(!showAll)}>
                {showAll ? (<><EyeOff className="h-3 w-3 mr-1" />Show fewer</>) : (<><Eye className="h-3 w-3 mr-1" />Show all {sorted.length} charts</>)}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
