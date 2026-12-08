"use client";

import { useState, useMemo } from "react";
import {
  BarChart, Bar, CartesianGrid, Line, LineChart, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Group, Notice, EmptyState, Table, Th, Td, InlineBar } from "@/components/workbench";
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
export const AXIS = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
export const GRID = "var(--viz-grid)";
export const TOOLTIP = {
  contentStyle: { backgroundColor: "hsl(var(--card))", border: "0.5px solid var(--separator)", borderRadius: 10, fontSize: 12, boxShadow: "0 4px 16px rgb(0 0 0 / 0.08)" },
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
                <th key={c} className="align-bottom text-[11px] font-normal text-muted-foreground" title={c}>
                  <div style={{ width: cell, writingMode: "vertical-rl", transform: "rotate(180deg)", maxHeight: 80 }} className="truncate">{label(c)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {values.map((row, ri) => (
              <tr key={ri}>
                <th className="whitespace-nowrap pr-1 text-right text-[11px] font-normal text-muted-foreground" title={columns[ri]}>{label(columns[ri])}</th>
                {row.map((v, ci) => (
                  <td key={ci}
                    className="rounded-[3px] text-center align-middle"
                    style={{ width: cell, height: cell, background: v == null ? "hsl(var(--fill))" : cellColor(v, scale) }}
                    title={`${columns[ri]} × ${columns[ci]}: ${v == null ? "not defined" : v.toFixed(3)}`}
                  >
                    {size <= 7 && v != null && (
                      <span className="text-[11px] tabular-nums" style={{ color: "hsl(var(--foreground))" }}>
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
      <div className="mt-3 flex items-center gap-1.5" aria-hidden>
        {stops.map((s) => (
          <div key={s} className="flex flex-col items-center gap-0.5">
            <div className="h-2.5 w-7 rounded-sm" style={{ background: cellColor(s, scale) }} />
            <span className="text-[11px] tabular-nums text-muted-foreground">{s > 0 && scale === "diverging" ? `+${s}` : s}</span>
          </div>
        ))}
      </div>
      {method && HEATMAP_NOTES[method] && <p className="mt-2 text-subhead text-muted-foreground">{HEATMAP_NOTES[method]}</p>}
    </div>
  );
}

function MissingPatterns({ patterns, totalRows }: { patterns: MissingPattern[]; totalRows?: number }) {
  return (
    <Group className="@3xl:col-span-2">
      <div className="px-4 pt-3.5 pb-2">
        <p className="text-callout font-medium text-foreground">Missing together</p>
        <p className="mt-0.5 text-subhead text-muted-foreground">
          The most common sets of columns empty in the same row{totalRows ? ` (of ${totalRows.toLocaleString()} rows)` : ""}. Columns
          that go missing together often share a cause.
        </p>
      </div>
      <Table>
        <thead>
          <tr>
            <Th>Columns</Th>
            <Th align="right">Rows</Th>
            <Th className="w-44">Share</Th>
          </tr>
        </thead>
        <tbody>
          {patterns.map((p, i) => (
            <tr key={i}>
              <Td>{p.columns.map(humanizeColumnName).join(", ")}</Td>
              <Td align="right">{p.rows.toLocaleString()}</Td>
              <Td>
                <span className="flex items-center gap-2">
                  <InlineBar value={p.pct / 100} className="w-24" />
                  <span className="w-12 text-right tabular-nums text-muted-foreground">{p.pct}%</span>
                </span>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Group>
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

  if (sorted.length === 0) {
    return (
      <Group>
        <EmptyState icon={Eye} title="No charts yet" description="They appear when the analysis finishes." />
      </Group>
    );
  }
  return (
    <div className="space-y-4">
      {outdated && (
        <Notice tone="info">
          These charts come from an older analysis. Re-run it for signed and rank correlations, category associations, date
          timelines and missing-value patterns.
        </Notice>
      )}
      <div className="grid gap-4 @3xl:grid-cols-2">
        {visible.map((chart, i) => (
          <Group key={i} padded>
            <p className="mb-3 text-callout font-medium text-foreground">{chart.title}</p>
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
          </Group>
        ))}
        {missingPatterns.length > 0 && <MissingPatterns patterns={missingPatterns} totalRows={totalRows} />}
      </div>
      {hiddenCount > 0 && (
        <div className="flex justify-center">
          <Button variant="secondary" size="sm" onClick={() => setShowAll(!showAll)}>
            {showAll ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showAll ? "Show fewer" : `Show all ${sorted.length} charts`}
          </Button>
        </div>
      )}
    </div>
  );
}
