"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis,
} from "recharts";
import { Loader2, Target } from "lucide-react";
import { Section, Group, Notice, NativeSelect, MetricStrip, Metric, EmptyState, Table, Th, Td, InlineBar } from "@/components/workbench";
import { SegmentedControl } from "@/components/motion";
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
        <p className="mb-2 text-subhead text-muted-foreground">Average {humanizeColumnName(target)} for each tenth of {humanizeColumnName(column)}. Dashed: overall average.</p>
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
        <p className="mb-2 text-subhead text-muted-foreground">Average {humanizeColumnName(target)} per value of {humanizeColumnName(column)}. Dashed: overall average.</p>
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
        <p className="mb-3 text-subhead text-muted-foreground">{humanizeColumnName(column)} for each class: line = full range, box = middle half, tick = median.</p>
        <div className="space-y-2">
          {chart.classes.map((c) => (
            <div key={c.label} className="flex items-center gap-2 text-subhead" title={`median ${fx(c.median)}, middle half ${fx(c.q1)} – ${fx(c.q3)}, ${c.count} rows`}>
              <span className="w-24 truncate text-muted-foreground">{c.label}</span>
              <div className="relative h-4 flex-1">
                <div className="absolute top-1/2 h-px" style={{ left: pos(c.min), right: `calc(100% - ${pos(c.max)})`, background: REFERENCE }} />
                <div className="absolute top-0.5 bottom-0.5 rounded-sm" style={{ left: pos(c.q1), width: `calc(${pos(c.q3)} - ${pos(c.q1)})`, background: SERIES, opacity: 0.35 }} />
                <div className="absolute top-0 bottom-0 w-0.5" style={{ left: pos(c.median), background: SERIES }} />
              </div>
              <span className="w-16 text-right tabular-nums">{fx(c.median)}</span>
            </div>
          ))}
          <div className="flex items-center gap-2 text-subhead text-muted-foreground">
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
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-subhead text-muted-foreground">Share of rows in class</span>
        <SegmentedControl<string>
          ariaLabel="Class"
          size="sm"
          value={String(klass)}
          onChange={(v) => setKlass(Number(v))}
          options={chart.classes.map((c, i) => ({ value: String(i), label: c }))}
        />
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

  const isClf = data?.task === "classification";
  return (
    <div className="space-y-8">
      <Section
        title="Column to predict"
        description="How strongly every column relates to it, which columns training would leave out, and columns that give the answer away."
      >
        <div className="flex items-center gap-2">
          <NativeSelect id="target-col" data-tour="target-select" aria-label="Column to predict" value={target} className="max-w-xs"
            onChange={(e) => { setTarget(e.target.value); setSelected(null); }}>
            <option value="">Choose a column…</option>
            {columns.map((c) => <option key={c} value={c}>{c}</option>)}
          </NativeSelect>
          {isFetching && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
      </Section>

      {!target && (
        <Group><EmptyState icon={Target} title="Choose a column" description="Pick the column a model should learn to predict." /></Group>
      )}
      {error && <Notice tone="destructive">{(error as Error).message}</Notice>}

      {data && (
        <>
          <MetricStrip>
            <Metric label="Task" value={<span className="capitalize">{data.task}</span>} />
            {isClf ? (
              <Metric label="Classes" value={data.target_summary.n_classes ?? "—"}
                detail={data.target_summary.imbalance_ratio != null ? `largest is ${data.target_summary.imbalance_ratio.toFixed(1)}× the smallest` : undefined} />
            ) : (
              <Metric label="Median" value={fmtNumber(data.target_summary.median)}
                detail={data.target_summary.skewness != null ? `skew ${data.target_summary.skewness.toFixed(2)}` : undefined} />
            )}
            <Metric label="Rows used" value={data.rows_used.toLocaleString()} detail={data.sampled ? "a sample" : undefined} />
            <Metric label="Rows without a target" value={data.missing_target.toLocaleString()}
              tone={data.missing_target > 0 ? "warning" : undefined} />
          </MetricStrip>

          {data.warnings.length > 0 && (
            <div className="space-y-2">
              {data.warnings.map((w) => (
                <Notice key={w} tone="warning" title="Possible leak">{w}</Notice>
              ))}
            </div>
          )}

          <div className="grid gap-8 @4xl:grid-cols-2">
            <Section
              title={`Link to ${humanizeColumnName(data.target)}`}
              description="Strength 0–1 with the measure that fits each pair of types; mutual information also catches links that go up and down. Select a row for its chart."
            >
              <Group>
                <Table>
                  <thead>
                    <tr>
                      <Th>Column</Th>
                      <Th>Strength</Th>
                      <Th align="right">Mutual info.</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.features.map((f) => {
                      const sel = current?.column === f.column;
                      return (
                        <tr key={f.column} onClick={() => f.chart && setSelected(f.column)}
                          className={f.chart ? (sel ? "cursor-pointer bg-primary/[0.07]" : "cursor-pointer hover:bg-fill/60") : ""}>
                          <Td>
                            <span className="block max-w-[11rem] truncate font-medium" title={f.column}>{f.column}</span>
                            <span className="block text-subhead text-muted-foreground">{f.kind}{f.missing_pct ? ` · ${f.missing_pct}% gaps` : ""}</span>
                          </Td>
                          <Td>
                            <span className="flex items-center gap-2" title={`${MEASURE_LABEL[f.measure] ?? f.measure}${f.pearson != null ? `, Pearson ${f.pearson.toFixed(2)}` : ""}`}>
                              <InlineBar value={f.strength ?? 0} className="w-16" />
                              <span className="tabular-nums">{f.strength == null ? "—" : f.strength.toFixed(2)}</span>
                              {f.spearman != null && <span className="text-subhead text-muted-foreground">{f.spearman >= 0 ? "rises" : "falls"}</span>}
                            </span>
                            <span className="block text-subhead text-muted-foreground">{MEASURE_LABEL[f.measure] ?? f.measure}</span>
                          </Td>
                          <Td align="right">
                            <span className="inline-flex items-center gap-2">
                              <InlineBar value={(f.mutual_information ?? 0) / maxMi} className="w-10" tone="muted" />
                              {f.mutual_information == null ? "—" : f.mutual_information.toFixed(3)}
                            </span>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </Group>
              {!!data.text_columns?.length && (
                <p className="text-subhead text-muted-foreground">
                  Free text ({data.text_columns.join(", ")}) has no single strength score; training reads it as word features.
                </p>
              )}
              {Object.keys(data.left_out).length > 0 && (
                <p className="text-subhead text-muted-foreground">
                  Training would leave out: {Object.entries(data.left_out).map(([c, r]) => `${c} (${r})`).join(", ")}.
                </p>
              )}
            </Section>

            {current?.chart && (
              <Section title={`${humanizeColumnName(current.column)} and ${humanizeColumnName(data.target)}`}>
                <Group padded>
                  <FeatureChartView key={current.column} chart={current.chart} target={data.target} column={current.column} />
                </Group>
              </Section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
