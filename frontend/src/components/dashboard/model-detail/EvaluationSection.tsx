"use client";

import { useMemo, useState } from "react";
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer,
  Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from "recharts";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { MetricRingCard } from "@/components/dashboard/MetricRingCard";
import { cn } from "@/lib/utils";
import { CheckCircle2, AlertTriangle } from "lucide-react";

/* Shape written by backend/app/services/evaluation.py */
type MetricMap = Record<string, number>;
interface CvMetric { mean: number; std: number; values: number[] }
export interface ModelEvaluation {
  task: "classification" | "regression";
  primary_metric: string;
  higher_is_better: Record<string, boolean>;
  split: { strategy: string; train_rows: number; test_rows: number };
  test: MetricMap;
  baseline: { description: string; metrics: MetricMap };
  versus_baseline: { metric: string; model: number | null; baseline: number | null; beats_baseline: boolean | null };
  cross_validation: { folds: number; metrics: Record<string, CvMetric> } | null;
  conformal: {
    method: string;
    calibration_rows: number;
    levels: { level: number; half_width: number; test_coverage: number | null }[];
  } | null;
  plots: {
    confusion_matrix?: { labels: string[]; matrix: number[][] };
    per_class?: { label: string; precision: number; recall: number; f1: number; support: number }[];
    roc_curves?: { label: string; fpr: number[]; tpr: number[] }[];
    pr_curves?: { label: string; recall: number[]; precision: number[]; prevalence: number }[];
    calibration?: { kind: string; ece: number; points: { predicted: number; observed: number; count: number }[] };
    scatter?: { actual: number[]; predicted: number[]; residual: number[] };
    residual_histogram?: { edges: number[]; counts: number[] };
    residual_summary?: { mean: number; std: number; skew: number | null };
    forecast?: {
      date_column: string;
      horizon: number;
      history: { dates: string[]; actual: number[] };
      test: { dates: string[]; actual: number[]; predicted: number[] };
      future: { dates: string[]; predicted: number[]; lower: (number | null)[]; upper: (number | null)[] };
    };
  };
}

const METRIC_LABELS: Record<string, string> = {
  accuracy: "Accuracy", balanced_accuracy: "Balanced accuracy", precision_macro: "Precision (macro)",
  recall_macro: "Recall (macro)", f1_macro: "F1 (macro)", f1_weighted: "F1 (weighted)", mcc: "Matthews corr.",
  roc_auc: "ROC AUC", average_precision: "Average precision", log_loss: "Log-loss", brier: "Brier score",
  rmse: "RMSE", mae: "MAE", median_ae: "Median abs. error", mape: "MAPE", r2: "R²",
  explained_variance: "Explained variance",
};
// Scores bounded to [0, 1] read as percentages in the rings.
const UNIT_METRICS = new Set([
  "accuracy", "balanced_accuracy", "precision_macro", "recall_macro", "f1_macro", "f1_weighted",
  "roc_auc", "average_precision", "r2", "explained_variance",
]);

const SERIES = "var(--viz-series-1)";
const REFERENCE = "var(--viz-reference)";
const ACTUAL = "hsl(var(--muted-foreground))"; // observed values: neutral, so the forecast stands out
const AXIS = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
const GRID = "hsl(var(--border))";
const TOOLTIP = {
  contentStyle: { backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: 12 },
  labelStyle: { color: "hsl(var(--muted-foreground))" },
  itemStyle: { color: "hsl(var(--foreground))" },
};

export function metricLabel(key: string) {
  return METRIC_LABELS[key] ?? key.replace(/_/g, " ");
}

export function formatMetric(key: string, v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (key === "mape") return `${(v * 100).toFixed(1)}%`;
  const abs = Math.abs(v);
  if (abs >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (abs >= 10) return v.toFixed(2);
  return v.toFixed(3);
}

function better(key: string, a: number, b: number, hib: Record<string, boolean>) {
  const higher = hib[key] ?? true;
  return higher ? a > b : a < b;
}

/* ── Headline cards (replace the old placeholder cards) ─────────────── */

export function EvaluationSummaryCards({ evaluation }: { evaluation?: ModelEvaluation | null }) {
  if (!evaluation) {
    return (
      <Card className="border border-border/60">
        <CardContent className="p-5 text-sm text-muted-foreground">
          This model was trained before full evaluation was added. Retrain it to see held-out scores,
          cross-validation and a baseline comparison.
        </CardContent>
      </Card>
    );
  }
  const isClf = evaluation.task === "classification";
  const keys = isClf ? ["f1_macro", "accuracy"] : ["r2", "rmse"];
  const vs = evaluation.versus_baseline;
  return (
    <>
      {keys.map((key) => {
        const v = evaluation.test[key];
        const base = evaluation.baseline.metrics[key];
        const cv = evaluation.cross_validation?.metrics[key];
        const diff = v != null && base != null ? v - base : null;
        return (
          <MetricRingCard
            key={key}
            label={`${metricLabel(key)} · test`}
            value={formatMetric(key, v)}
            trend={diff != null ? `${diff >= 0 ? "+" : ""}${formatMetric(key, diff)} vs baseline` : undefined}
            trendUp={diff != null ? better(key, v, base, evaluation.higher_is_better) : true}
            percentage={UNIT_METRICS.has(key) && v != null ? Math.max(0, Math.min(100, Math.round(v * 100))) : 0}
            sublabel={cv ? `Cross-validation ${formatMetric(key, cv.mean)} ± ${formatMetric(key, cv.std)}` : "No cross-validation"}
          />
        );
      })}
      <Card className="border border-border/60">
        <CardContent className="p-5 space-y-2">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-widest">Versus baseline</p>
          <div className="flex items-center gap-2">
            {vs.beats_baseline === true ? (
              <Badge variant="success" className="text-[11px]"><CheckCircle2 className="mr-1 h-3 w-3" />Beats baseline</Badge>
            ) : vs.beats_baseline === false ? (
              <Badge variant="destructive" className="text-[11px]"><AlertTriangle className="mr-1 h-3 w-3" />No better than baseline</Badge>
            ) : (
              <Badge variant="secondary" className="text-[11px]">Not comparable</Badge>
            )}
          </div>
          <p className="text-sm">
            {metricLabel(vs.metric)}: <span className="font-semibold tabular-nums">{formatMetric(vs.metric, vs.model)}</span>{" "}
            vs <span className="tabular-nums">{formatMetric(vs.metric, vs.baseline)}</span>
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">{evaluation.baseline.description}.</p>
          <p className="text-xs text-muted-foreground">
            {evaluation.split.test_rows} held-out rows ({evaluation.split.strategy} split), {evaluation.split.train_rows} for training.
          </p>
        </CardContent>
      </Card>
    </>
  );
}

/* ── Tab content ─────────────────────────────────────────────────────── */

function ChartCard({ title, note, children, className }: { title: string; note?: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("border border-border/60", className)}>
      <CardContent className="p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {note && <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{note}</p>}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

function MetricsTable({ evaluation }: { evaluation: ModelEvaluation }) {
  const cv = evaluation.cross_validation;
  const keys = Object.keys(evaluation.test);
  return (
    <ChartCard
      title="Scores"
      note={`Test: the ${evaluation.split.test_rows} held-out rows. Cross-validation: mean ± spread over ${cv?.folds ?? 0} folds of the training rows. Baseline: ${evaluation.baseline.description.toLowerCase()}.`}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-b border-border/40 text-muted-foreground">
              <th className="text-left py-2 pr-4 font-medium">Metric</th>
              <th className="text-right py-2 px-3 font-medium">Test</th>
              <th className="text-right py-2 px-3 font-medium">Cross-validation</th>
              <th className="text-right py-2 pl-3 font-medium">Baseline</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/20">
            {keys.map((key) => {
              const v = evaluation.test[key];
              const b = evaluation.baseline.metrics[key];
              const c = cv?.metrics[key];
              const higher = evaluation.higher_is_better[key];
              return (
                <tr key={key}>
                  <td className="py-2 pr-4">
                    {metricLabel(key)}
                    <span className="ml-1 text-muted-foreground">{higher === undefined ? "" : higher ? "↑" : "↓"}</span>
                  </td>
                  <td className={cn("text-right py-2 px-3 font-mono tabular-nums", b != null && v != null && !better(key, v, b, evaluation.higher_is_better) && "text-destructive")}>
                    {formatMetric(key, v)}
                  </td>
                  <td className="text-right py-2 px-3 font-mono tabular-nums text-muted-foreground">
                    {c ? `${formatMetric(key, c.mean)} ± ${formatMetric(key, c.std)}` : "—"}
                  </td>
                  <td className="text-right py-2 pl-3 font-mono tabular-nums text-muted-foreground">{formatMetric(key, b)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-foreground">↑ higher is better · ↓ lower is better · red: no better than the baseline</p>
    </ChartCard>
  );
}

function ConfusionMatrix({ labels, matrix }: { labels: string[]; matrix: number[][] }) {
  return (
    <ChartCard title="Confusion matrix" note="Rows: actual class. Columns: predicted class. Shading: share of each actual class.">
      <div className="overflow-x-auto">
        <table className="text-[12px] border-separate" style={{ borderSpacing: 2 }}>
          <thead>
            <tr>
              <th className="p-1 text-left text-muted-foreground font-medium">actual ↓ / predicted →</th>
              {labels.map((l) => <th key={l} className="p-1 font-medium text-muted-foreground max-w-[90px] truncate">{l}</th>)}
            </tr>
          </thead>
          <tbody>
            {matrix.map((row, i) => {
              const total = row.reduce((a, b) => a + b, 0) || 1;
              return (
                <tr key={labels[i]}>
                  <th className="p-1 pr-3 text-left font-medium text-muted-foreground max-w-[120px] truncate">{labels[i]}</th>
                  {row.map((n, j) => {
                    const share = n / total;
                    return (
                      <td
                        key={j}
                        title={`Actual ${labels[i]}, predicted ${labels[j]}: ${n} (${(share * 100).toFixed(1)}% of ${labels[i]})`}
                        className="text-center font-mono tabular-nums rounded min-w-[56px] h-10"
                        style={{
                          background: `color-mix(in srgb, var(--viz-series-1) ${Math.round(share * 85)}%, transparent)`,
                          color: share > 0.55 ? "white" : undefined,
                          outline: i === j ? "1px solid hsl(var(--border))" : undefined,
                        }}
                      >
                        {n}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}

function CurveChart({
  points, reference, xLabel, yLabel, name, showDots = false,
}: {
  points: { x: number; y: number; count?: number }[];
  reference: { x: number; y: number }[];
  xLabel: string; yLabel: string; name: string;
  /** Mark each point (binned charts, where a point may hold few rows). */
  showDots?: boolean;
}) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
        <CartesianGrid stroke={GRID} strokeOpacity={0.4} />
        <XAxis type="number" dataKey="x" domain={[0, 1]} tick={AXIS} label={{ value: xLabel, position: "insideBottom", offset: -10, style: AXIS }} />
        <YAxis type="number" dataKey="y" domain={[0, 1]} tick={AXIS} width={56} label={{ value: yLabel, angle: -90, position: "insideLeft", offset: 4, style: { ...AXIS, textAnchor: "middle" } }} />
        <Tooltip
          {...TOOLTIP}
          formatter={(v: number, _n, item: any) =>
            [item?.payload?.count != null ? `${v.toFixed(3)} (${item.payload.count} rows)` : v.toFixed(3), item?.name ?? yLabel]}
          labelFormatter={(x: number) => `${xLabel} ${Number(x).toFixed(3)}`}
        />
        <Line data={reference} dataKey="y" name="Reference" stroke={REFERENCE} strokeDasharray="4 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
        <Line
          data={points} dataKey="y" name={name} stroke={SERIES} strokeWidth={2} isAnimationActive={false}
          dot={showDots ? { r: 4, fill: SERIES, stroke: "hsl(var(--card))", strokeWidth: 2 } : false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

function ClassificationCharts({ evaluation }: { evaluation: ModelEvaluation }) {
  const { plots } = evaluation;
  const classes = (plots.roc_curves ?? []).map((c) => c.label);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const current = selected ?? classes[0];
  const roc = plots.roc_curves?.find((c) => c.label === current);
  const pr = plots.pr_curves?.find((c) => c.label === current);
  const cal = plots.calibration;
  const isMulti = (plots.confusion_matrix?.labels.length ?? 0) > 2;

  return (
    <>
      {classes.length > 1 && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Curves for class</span>
          <select
            className="rounded-md border border-border bg-background px-2 py-1 text-xs"
            value={current}
            onChange={(e) => setSelected(e.target.value)}
          >
            {classes.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <span className="text-muted-foreground">(one class versus the rest)</span>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {roc && (
          <ChartCard
            title={`ROC curve · ${roc.label}`}
            note={`Area under the curve: ${formatMetric("roc_auc", evaluation.test.roc_auc)}${isMulti ? " (macro average over classes)" : ""}. Dashed line: random guessing.`}
          >
            <CurveChart
              name="Model"
              xLabel="False positive rate" yLabel="True positive rate"
              points={roc.fpr.map((x, i) => ({ x, y: roc.tpr[i] }))}
              reference={[{ x: 0, y: 0 }, { x: 1, y: 1 }]}
            />
          </ChartCard>
        )}
        {pr && (
          <ChartCard
            title={`Precision–recall · ${pr.label}`}
            note={`Dashed line: share of rows that are ${pr.label} (${(pr.prevalence * 100).toFixed(1)}%), what guessing achieves.`}
          >
            <CurveChart
              name="Model"
              xLabel="Recall" yLabel="Precision"
              points={pr.recall.map((x, i) => ({ x, y: pr.precision[i] }))}
              reference={[{ x: 0, y: pr.prevalence }, { x: 1, y: pr.prevalence }]}
            />
          </ChartCard>
        )}
        {cal && cal.points.length > 0 && (
          <ChartCard
            title="Calibration"
            note={`Do predicted probabilities (${cal.kind}) match how often it happened? Each dot is a band of rows (hover for how many); bands with few rows are noisy. Dashed line: perfect. Average gap (ECE): ${formatMetric("brier", cal.ece)}.`}
          >
            <CurveChart
              name="Observed"
              showDots
              xLabel="Predicted probability" yLabel="Observed frequency"
              points={cal.points.map((p) => ({ x: p.predicted, y: p.observed, count: p.count }))}
              reference={[{ x: 0, y: 0 }, { x: 1, y: 1 }]}
            />
          </ChartCard>
        )}
        {plots.per_class && (
          <ChartCard title="Per class" note="Support: number of held-out rows of that class.">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-b border-border/40 text-muted-foreground">
                  <th className="text-left py-1.5 font-medium">Class</th>
                  <th className="text-right py-1.5 font-medium">Precision</th>
                  <th className="text-right py-1.5 font-medium">Recall</th>
                  <th className="text-right py-1.5 font-medium">F1</th>
                  <th className="text-right py-1.5 font-medium">Support</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/20">
                {plots.per_class.map((c) => (
                  <tr key={c.label}>
                    <td className="py-1.5 max-w-[140px] truncate">{c.label}</td>
                    <td className="text-right font-mono tabular-nums">{c.precision.toFixed(3)}</td>
                    <td className="text-right font-mono tabular-nums">{c.recall.toFixed(3)}</td>
                    <td className="text-right font-mono tabular-nums">{c.f1.toFixed(3)}</td>
                    <td className="text-right font-mono tabular-nums">{c.support}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ChartCard>
        )}
      </div>
      {plots.confusion_matrix && <ConfusionMatrix {...plots.confusion_matrix} />}
    </>
  );
}

function RegressionCharts({ evaluation }: { evaluation: ModelEvaluation }) {
  const { plots, conformal } = evaluation;
  const scatter = useMemo(
    () => (plots.scatter ? plots.scatter.actual.map((a, i) => ({
      actual: a, predicted: plots.scatter!.predicted[i], residual: plots.scatter!.residual[i],
    })) : []),
    [plots.scatter],
  );
  const axis = niceAxis(
    Math.min(...scatter.map((p) => Math.min(p.actual, p.predicted))),
    Math.max(...scatter.map((p) => Math.max(p.actual, p.predicted))),
  );
  const [lo, hi] = axis.domain;
  const hist = plots.residual_histogram
    ? plots.residual_histogram.counts.map((count, i) => ({
        bin: (plots.residual_histogram!.edges[i] + plots.residual_histogram!.edges[i + 1]) / 2,
        count,
      }))
    : [];
  const fmt = (v: number) => formatMetric("rmse", v);

  return (
    <>
      {plots.forecast && <ForecastChart forecast={plots.forecast} conformal={conformal} />}
      {conformal && (
        <ChartCard
          title="Prediction ranges"
          note={`Each prediction comes with a range that should contain the true value at the stated rate. Widths come from ${conformal.calibration_rows} out-of-fold errors (${conformal.method}); coverage is checked on the held-out rows.`}
        >
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-border/40 text-muted-foreground">
                <th className="text-left py-1.5 font-medium">Target coverage</th>
                <th className="text-right py-1.5 font-medium">Range</th>
                <th className="text-right py-1.5 font-medium">Achieved on test rows</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/20">
              {conformal.levels.map((l) => (
                <tr key={l.level}>
                  <td className="py-1.5">{Math.round(l.level * 100)}%</td>
                  <td className="text-right font-mono tabular-nums">prediction ± {fmt(l.half_width)}</td>
                  <td className="text-right font-mono tabular-nums">{l.test_coverage == null ? "—" : `${(l.test_coverage * 100).toFixed(1)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ChartCard>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <ChartCard title="Predicted vs actual" note="Held-out rows. Dashed line: perfect predictions.">
          <ResponsiveContainer width="100%" height={260}>
            <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
              <CartesianGrid stroke={GRID} strokeOpacity={0.4} />
              <XAxis type="number" dataKey="actual" name="Actual" domain={[lo, hi]} ticks={axis.ticks} tick={AXIS} tickFormatter={fmt} label={{ value: "Actual", position: "insideBottom", offset: -10, style: AXIS }} />
              <YAxis type="number" dataKey="predicted" name="Predicted" domain={[lo, hi]} ticks={axis.ticks} tick={AXIS} tickFormatter={fmt} width={52} />
              <Tooltip {...TOOLTIP} cursor={{ strokeDasharray: "3 3" }} formatter={(v: number) => fmt(v)} />
              <ReferenceLine segment={[{ x: lo, y: lo }, { x: hi, y: hi }]} stroke={REFERENCE} strokeDasharray="4 4" />
              <Scatter data={scatter} fill={SERIES} fillOpacity={0.6} isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Residuals vs predicted" note="Error (actual − predicted). A pattern or funnel shape means the model is systematically off somewhere.">
          <ResponsiveContainer width="100%" height={260}>
            <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
              <CartesianGrid stroke={GRID} strokeOpacity={0.4} />
              <XAxis type="number" dataKey="predicted" name="Predicted" domain={["auto", "auto"]} tick={AXIS} tickFormatter={fmt} label={{ value: "Predicted", position: "insideBottom", offset: -10, style: AXIS }} />
              <YAxis type="number" dataKey="residual" name="Residual" tick={AXIS} tickFormatter={fmt} width={52} />
              <Tooltip {...TOOLTIP} cursor={{ strokeDasharray: "3 3" }} formatter={(v: number) => fmt(v)} />
              <ReferenceLine y={0} stroke={REFERENCE} strokeDasharray="4 4" />
              <Scatter data={scatter} fill={SERIES} fillOpacity={0.6} isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
        </ChartCard>
        {hist.length > 0 && (
          <ChartCard
            title="Residual distribution"
            note={plots.residual_summary ? `Mean ${fmt(plots.residual_summary.mean)} (near 0 means no overall bias), spread ${fmt(plots.residual_summary.std)}.` : undefined}
            className="md:col-span-2"
          >
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={hist} margin={{ top: 8, right: 12, bottom: 18, left: 0 }} barCategoryGap={2}>
                <CartesianGrid stroke={GRID} strokeOpacity={0.4} vertical={false} />
                <XAxis dataKey="bin" tick={AXIS} tickFormatter={fmt} minTickGap={28} label={{ value: "Residual", position: "insideBottom", offset: -10, style: AXIS }} />
                <YAxis tick={AXIS} width={36} allowDecimals={false} />
                <Tooltip {...TOOLTIP} formatter={(v: number) => [v, "Rows"]} labelFormatter={(b: number) => `around ${fmt(b)}`} />
                <Bar dataKey="count" fill={SERIES} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
      </div>
    </>
  );
}

type ForecastPlot = NonNullable<ModelEvaluation["plots"]["forecast"]>;

function shortDate(iso: string) {
  // Dates without a zone are wall-clock dates: read and show them as UTC so they never shift a day.
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const timed = d.getUTCHours() !== 0 || d.getUTCMinutes() !== 0;
  return d.toLocaleDateString(undefined, {
    month: "short", day: "numeric", year: "2-digit", timeZone: "UTC",
    ...(timed ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

/** Actual values (solid), the model's forecasts (dashed) and their 90% range (band) on one time axis. */
function ForecastChart({ forecast, conformal }: { forecast: ForecastPlot; conformal: ModelEvaluation["conformal"] }) {
  const ninety = conformal?.levels.find((l) => l.level === 0.9)?.half_width ?? null;
  const data = useMemo(() => {
    const rows: { date: string; actual?: number; forecast?: number; range?: [number, number] }[] = [];
    forecast.history.dates.forEach((d, i) => rows.push({ date: d, actual: forecast.history.actual[i] }));
    forecast.test.dates.forEach((d, i) => {
      const p = forecast.test.predicted[i];
      rows.push({
        date: d, actual: forecast.test.actual[i], forecast: p,
        ...(ninety != null ? { range: [p - ninety, p + ninety] as [number, number] } : {}),
      });
    });
    forecast.future.dates.forEach((d, i) => {
      const lo = forecast.future.lower[i];
      const hi = forecast.future.upper[i];
      rows.push({
        date: d, forecast: forecast.future.predicted[i],
        ...(lo != null && hi != null ? { range: [lo, hi] as [number, number] } : {}),
      });
    });
    return rows;
  }, [forecast, ninety]);

  const values = data.flatMap((r) => [r.actual, r.forecast, ...(r.range ?? [])]).filter((v): v is number => v != null);
  const axis = niceAxis(Math.min(...values), Math.max(...values));
  const fmt = (v: number) => formatMetric("rmse", v);
  const testStart = forecast.test.dates[0];
  const futureStart = forecast.future.dates[0];
  const steps = forecast.horizon === 1 ? "1 step" : `${forecast.horizon} steps`;

  return (
    <ChartCard
      title="Forecast"
      note={`Each forecast uses only values known ${steps} earlier. The test period shows how those forecasts did against what happened; after it come the next ${steps}.`}
    >
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground mb-2" aria-hidden>
        <span className="flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" stroke={ACTUAL} strokeWidth="2" /></svg>Actual</span>
        <span className="flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" stroke={SERIES} strokeWidth="2" strokeDasharray="4 3" /></svg>Forecast</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: SERIES, opacity: 0.18 }} />90% range</span>
      </div>
      <ResponsiveContainer width="100%" height={300}>
        <ComposedChart data={data} margin={{ top: 16, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={GRID} strokeOpacity={0.4} vertical={false} />
          <XAxis dataKey="date" tick={AXIS} tickFormatter={shortDate} minTickGap={40} />
          <YAxis domain={axis.domain} ticks={axis.ticks} tick={AXIS} tickFormatter={fmt} width={52} />
          <Tooltip
            {...TOOLTIP}
            labelFormatter={(d: string) => shortDate(d)}
            formatter={(v: number | [number, number], name: string) =>
              Array.isArray(v) ? [`${fmt(v[0])} – ${fmt(v[1])}`, "90% range"] : [fmt(v), name === "actual" ? "Actual" : "Forecast"]}
          />
          {testStart && (
            <ReferenceLine x={testStart} stroke={REFERENCE} strokeDasharray="4 4"
              label={{ value: "Test period", position: "insideTopLeft", style: AXIS }} />
          )}
          {futureStart && (
            <ReferenceLine x={futureStart} stroke={REFERENCE} strokeDasharray="4 4"
              label={{ value: "Next", position: "insideTopLeft", style: AXIS }} />
          )}
          <Area dataKey="range" stroke="none" fill={SERIES} fillOpacity={0.18} isAnimationActive={false} activeDot={false} />
          <Line dataKey="actual" stroke={ACTUAL} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls={false} />
          <Line dataKey="forecast" stroke={SERIES} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

/** Axis range rounded outward to a 1-2-5 step, with ~5 ticks (0, 50, 100 …). */
function niceAxis(min: number, max: number): { domain: [number, number]; ticks: number[] } {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
    return { domain: [min - 1, max + 1], ticks: [min - 1, min, max + 1] };
  }
  const raw = (max - min) / 5;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Number(t.toPrecision(12)));
  return { domain: [lo, hi], ticks };
}

export function EvaluationSection({ evaluation }: { evaluation?: ModelEvaluation | null }) {
  if (!evaluation) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          No detailed evaluation for this model. Retrain it to get held-out scores, cross-validation,
          a baseline comparison and charts.
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <MetricsTable evaluation={evaluation} />
      {evaluation.task === "classification"
        ? <ClassificationCharts evaluation={evaluation} />
        : <RegressionCharts evaluation={evaluation} />}
    </div>
  );
}
