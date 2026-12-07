"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis,
} from "recharts";
import { AlertTriangle, Loader2, Target } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { humanizeColumnName } from "@/lib/utils";
import { AXIS, GRID, REFERENCE, SERIES, TOOLTIP, fmtNumber } from "./DatasetCharts";

/* Shape written by backend/app/services/target_analysis.py */
type FeatureChart =
  | { type: "binned_means"; is_date: boolean; bins: { x: number; mean: number; count: number }[]; overall_mean: number }
  | { type: "group_means"; groups: { label: string; mean: number; count: number }[]; overall_mean: number }
  | { type: "class_boxes"; is_date: boolean; classes: { label: string; min: number; q1: number; median: number; q3: number; max: number; mean: number; count: number }[] }
  | { type: "class_shares"; classes: string[]; groups: { label: string; count: number; shares: number[] }[] };

interface FeatureLink {
  column: string;
  kind: "numeric" | "categorical" | "date";
  measure: string;
  strength: number | null;
  pearson?: number | null;
  spearman?: number | null;
  mutual_information?: number;
  missing_pct: number;
  chart?: FeatureChart | null;
}

interface TargetReport {
  target: string;
  task: "classification" | "regression";
  rows_used: number;
  sampled: boolean;
  missing_target: number;
  target_summary: {
    classes?: { label: string; count: number; pct: number }[];
    n_classes?: number;
    imbalance_ratio?: number | null;
    histogram?: { bins: number[]; counts: number[] };
    median?: number;
    mean?: number;
    skewness?: number | null;
  };
  features: FeatureLink[];
  left_out: Record<string, string>;
  text_columns?: string[];
  warnings: string[];
}

const MEASURE_LABEL: Record<string, string> = {
  spearman: "Spearman |ρ|",
  "correlation ratio": "Correlation ratio η",
  cramers_v: "Cramér's V",
};

function asDate(ms: number) {
  return new Date(ms / 1e6).toLocaleDateString(undefined, { year: "numeric", month: "short", timeZone: "UTC" });
}

function FeatureChartView({ chart, target, column }: { chart: FeatureChart; target: string; column: string }) {
  const [klass, setKlass] = useState(0);
  if (chart.type === "binned_means") {
    const fx = (v: number) => (chart.is_date ? asDate(v) : fmtNumber(v));
    return (
      <>
        <p className="text-[10px] text-muted-foreground mb-1">Average {humanizeColumnName(target)} for each tenth of {humanizeColumnName(column)}. Dashed: overall average.</p>
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart data={chart.bins} margin={{ top: 8, right: 12, left: -6, bottom: 4 }}>
            <CartesianGrid stroke={GRID} strokeOpacity={0.4} vertical={false} />
            <XAxis dataKey="x" type="number" domain={["dataMin", "dataMax"]} tick={AXIS} tickFormatter={fx} />
            <YAxis tick={AXIS} tickFormatter={(v) => fmtNumber(v)} domain={["auto", "auto"]} />
            <Tooltip {...TOOLTIP} labelFormatter={(v: number) => `${humanizeColumnName(column)} ≈ ${fx(v)}`}
              formatter={(v: number, _n, p) => [`${fmtNumber(v)} (${p.payload.count} rows)`, `Avg ${humanizeColumnName(target)}`]} />
            <ReferenceLine y={chart.overall_mean} stroke={REFERENCE} strokeDasharray="4 4" />
            <Line dataKey="mean" stroke={SERIES} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Scatter dataKey="mean" fill={SERIES} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </>
    );
  }
  if (chart.type === "group_means") {
    return (
      <>
        <p className="text-[10px] text-muted-foreground mb-1">Average {humanizeColumnName(target)} per value of {humanizeColumnName(column)}. Dashed: overall average.</p>
        <ResponsiveContainer width="100%" height={Math.max(160, chart.groups.length * 24 + 30)}>
          <BarChart data={chart.groups} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
            <CartesianGrid stroke={GRID} strokeOpacity={0.4} horizontal={false} />
            <XAxis type="number" tick={AXIS} tickFormatter={(v) => fmtNumber(v)} />
            <YAxis type="category" dataKey="label" tick={AXIS} width={96} tickFormatter={(v: string) => (v.length > 14 ? v.slice(0, 13) + "…" : v)} />
            <Tooltip {...TOOLTIP} formatter={(v: number, _n, p) => [`${fmtNumber(v)} (${p.payload.count} rows)`, `Avg ${humanizeColumnName(target)}`]} />
            <ReferenceLine x={chart.overall_mean} stroke={REFERENCE} strokeDasharray="4 4" />
            <Bar dataKey="mean" fill={SERIES} radius={[0, 3, 3, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </>
    );
  }
  if (chart.type === "class_boxes") {
    const all = chart.classes.flatMap((c) => [c.min, c.max]);
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const pos = (v: number) => `${hi === lo ? 50 : ((v - lo) / (hi - lo)) * 100}%`;
    const fx = (v: number) => (chart.is_date ? asDate(v) : fmtNumber(v));
    return (
      <>
        <p className="text-[10px] text-muted-foreground mb-2">{humanizeColumnName(column)} for each class: line = full range, box = middle half, tick = median.</p>
        <div className="space-y-2">
          {chart.classes.map((c) => (
            <div key={c.label} className="flex items-center gap-2 text-[11px]" title={`median ${fx(c.median)}, middle half ${fx(c.q1)} – ${fx(c.q3)}, ${c.count} rows`}>
              <span className="w-24 truncate text-muted-foreground">{c.label}</span>
              <div className="relative h-4 flex-1">
                <div className="absolute top-1/2 h-px" style={{ left: pos(c.min), right: `calc(100% - ${pos(c.max)})`, background: REFERENCE }} />
                <div className="absolute top-0.5 bottom-0.5 rounded-sm" style={{ left: pos(c.q1), width: `calc(${pos(c.q3)} - ${pos(c.q1)})`, background: SERIES, opacity: 0.35 }} />
                <div className="absolute top-0 bottom-0 w-0.5" style={{ left: pos(c.median), background: SERIES }} />
              </div>
              <span className="w-16 text-right font-mono tabular-nums">{fx(c.median)}</span>
            </div>
          ))}
          <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
            <span className="w-24" />
            <div className="flex flex-1 justify-between"><span>{fx(lo)}</span><span>{fx(hi)}</span></div>
            <span className="w-16" />
          </div>
        </div>
      </>
    );
  }
  // class_shares: one class at a time, so each chart has one series.
  const data = chart.groups.map((g) => ({ label: g.label, share: g.shares[klass] * 100, count: g.count }));
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 mb-1">
        <span className="text-[10px] text-muted-foreground">Share of rows in class</span>
        {chart.classes.map((c, i) => (
          <button key={c} onClick={() => setKlass(i)}
            className={`text-[10px] rounded px-1.5 py-0.5 border ${i === klass ? "border-foreground/40 text-foreground" : "border-border text-muted-foreground"}`}>
            {c}
          </button>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={Math.max(160, data.length * 24 + 30)}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
          <CartesianGrid stroke={GRID} strokeOpacity={0.4} horizontal={false} />
          <XAxis type="number" domain={[0, 100]} tick={AXIS} tickFormatter={(v) => `${v}%`} />
          <YAxis type="category" dataKey="label" tick={AXIS} width={96} tickFormatter={(v: string) => (v.length > 14 ? v.slice(0, 13) + "…" : v)} />
          <Tooltip {...TOOLTIP} formatter={(v: number, _n, p) => [`${v.toFixed(1)}% of ${p.payload.count} rows`, chart.classes[klass]]} />
          <Bar dataKey="share" fill={SERIES} radius={[0, 3, 3, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

export function TargetAnalysis({ slug, datasetId, columns }: { slug: string; datasetId: string; columns: string[] }) {
  const [target, setTarget] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const { data, isFetching, error } = useQuery({
    queryKey: ["target-analysis", datasetId, target],
    queryFn: () => apiClient.get<TargetReport>(
      `/workspaces/${slug}/datasets/${datasetId}/target-analysis?target=${encodeURIComponent(target)}`,
    ),
    enabled: !!target,
    staleTime: 5 * 60_000,
  });
  const charted = useMemo(() => (data?.features ?? []).filter((f) => f.chart), [data]);
  const current = charted.find((f) => f.column === selected) ?? charted[0];
  const maxMi = Math.max(1e-9, ...(data?.features ?? []).map((f) => f.mutual_information ?? 0));

  return (
    <div className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Target className="h-4 w-4 text-muted-foreground" />
        <label className="text-[12px] font-medium" htmlFor="target-col">What do you want to predict?</label>
        <select id="target-col" value={target} onChange={(e) => { setTarget(e.target.value); setSelected(null); }}
          className="h-8 rounded-md border border-border bg-background px-2 text-[12px]">
          <option value="">Choose a column…</option>
          {columns.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>

      {!target && (
        <p className="text-[11px] text-muted-foreground">
          See how strongly every column relates to the column you want to predict, which columns training would
          leave out, and warnings about columns that give the answer away.
        </p>
      )}
      {error && <p className="text-[11px] text-destructive">{(error as Error).message}</p>}

      {data && (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px]">
            <span><span className="text-muted-foreground">Task:</span> <span className="font-medium capitalize">{data.task}</span></span>
            {data.task === "classification" ? (
              <>
                <span><span className="text-muted-foreground">Classes:</span> {data.target_summary.n_classes}</span>
                {data.target_summary.imbalance_ratio != null && (
                  <span><span className="text-muted-foreground">Largest / smallest class:</span> {data.target_summary.imbalance_ratio.toFixed(1)}×</span>
                )}
              </>
            ) : (
              <>
                <span><span className="text-muted-foreground">Median:</span> {fmtNumber(data.target_summary.median)}</span>
                {data.target_summary.skewness != null && <span><span className="text-muted-foreground">Skew:</span> {data.target_summary.skewness.toFixed(2)}</span>}
              </>
            )}
            <span><span className="text-muted-foreground">Rows:</span> {data.rows_used.toLocaleString()}{data.sampled ? " (sample)" : ""}</span>
            {data.missing_target > 0 && <span><span className="text-muted-foreground">Rows without a target:</span> {data.missing_target}</span>}
          </div>

          {data.warnings.map((w) => (
            <div key={w} className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px]">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 text-amber-500 shrink-0" aria-label="Warning" />
              <span><span className="font-medium">Possible leak:</span> {w}</span>
            </div>
          ))}

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-border/30 bg-muted/10 p-3">
              <p className="text-[11px] font-semibold mb-1">Link to {humanizeColumnName(data.target)}</p>
              <p className="text-[10px] text-muted-foreground mb-2">
                Strength 0–1 with the measure that fits each pair of types. Mutual information also catches
                links that go up and down. Click a row for its chart.
              </p>
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="text-muted-foreground border-b border-border/40">
                    <th className="text-left font-medium py-1">Column</th>
                    <th className="text-left font-medium py-1">Strength</th>
                    <th className="text-right font-medium py-1">Mutual info.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {data.features.map((f) => (
                    <tr key={f.column} onClick={() => f.chart && setSelected(f.column)}
                      className={`${f.chart ? "cursor-pointer hover:bg-muted/30" : ""} ${current?.column === f.column ? "bg-muted/40" : ""}`}>
                      <td className="py-1 pr-2">
                        <div className="truncate max-w-[9rem]" title={f.column}>{f.column}</div>
                        <div className="text-[9px] text-muted-foreground">{f.kind}{f.missing_pct ? ` · ${f.missing_pct}% missing` : ""}</div>
                      </td>
                      <td className="py-1" title={`${MEASURE_LABEL[f.measure] ?? f.measure}${f.pearson != null ? `, Pearson ${f.pearson.toFixed(2)}` : ""}`}>
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 rounded-full bg-muted overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${(f.strength ?? 0) * 100}%`, background: SERIES }} />
                          </div>
                          <span className="font-mono tabular-nums">{f.strength == null ? "—" : f.strength.toFixed(2)}</span>
                          {f.spearman != null && <span className="text-[9px] text-muted-foreground">{f.spearman >= 0 ? "rises" : "falls"}</span>}
                        </div>
                        <div className="text-[9px] text-muted-foreground">{MEASURE_LABEL[f.measure] ?? f.measure}</div>
                      </td>
                      <td className="py-1 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <div className="h-1.5 w-10 rounded-full bg-muted overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${((f.mutual_information ?? 0) / maxMi) * 100}%`, background: REFERENCE }} />
                          </div>
                          <span className="font-mono tabular-nums">{f.mutual_information == null ? "—" : f.mutual_information.toFixed(3)}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!!data.text_columns?.length && (
                <p className="text-[10px] text-muted-foreground mt-2">
                  Free text ({data.text_columns.join(", ")}) has no single strength score; training reads it as word features.
                </p>
              )}
              {Object.keys(data.left_out).length > 0 && (
                <p className="text-[10px] text-muted-foreground mt-2">
                  Training would leave out: {Object.entries(data.left_out).map(([c, r]) => `${c} (${r})`).join(", ")}.
                </p>
              )}
            </div>

            {current?.chart && (
              <div className="rounded-lg border border-border/30 bg-muted/10 p-3">
                <p className="text-[11px] font-semibold mb-1">{humanizeColumnName(current.column)} vs {humanizeColumnName(data.target)}</p>
                <FeatureChartView key={current.column} chart={current.chart} target={data.target} column={current.column} />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
