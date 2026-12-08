"use client";

import { useMemo, useState } from "react";
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer,
  Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from "recharts";
import { CheckCircle2, AlertTriangle, MinusCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Section, Group, Metric, MetricStrip, Notice, EmptyState, Table, Th, Td, NativeSelect,
} from "@/components/workbench";
import { DiagnosticsSection } from "./DiagnosticsSection";

/* Shape written by backend/app/services/evaluation.py */
type MetricMap = Record<string, number>;
export interface ThresholdRow { threshold: number; precision: number | null; recall: number | null; flagged_share: number | null }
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
  test_intervals?: { method: string; metrics: Record<string, { low: number; high: number; level: number }> };
  threshold?: {
    value: number; chosen_by: string; metric: string; oof_at_default: number | null; oof_at_value: number | null;
    chosen: number; at_chosen: ThresholdRow; table: ThresholdRow[];
  };
  groups?: {
    column: string;
    groups: Array<Record<string, number | string | null> & { group: string; rows: number }>;
    gaps: Record<string, number | null>;
    positive_rate_ratio: number | null;
    left_out: number;
    note: string;
  };
  learning_curve?: { metric: string; still_improving: boolean | null; points: { share: number; rows: number; test: number | null; train: number | null }[] };
  permutation_importance?: { metric: string; baseline_score: number; repeats: number; features: { feature: string; mean: number; std: number }[] };
  partial_dependence?: {
    output: string;
    features: { feature: string; kind: "numeric" | "categorical"; values: (number | string)[]; average: number[]; ice: number[][] }[];
  };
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
      series?: string | null; // a multi-series model: the series shown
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
// Scores bounded to [0, 1] get a bar with the baseline marked.
const UNIT_METRICS = new Set([
  "accuracy", "balanced_accuracy", "precision_macro", "recall_macro", "f1_macro", "f1_weighted",
  "roc_auc", "average_precision", "r2", "explained_variance",
]);

/* Chart styling, the same as the dataset charts (DatasetCharts.tsx). */
export const SERIES = "var(--viz-series-1)";
export const REFERENCE = "var(--viz-reference)";
const ACTUAL = "hsl(var(--muted-foreground))"; // observed values: neutral, so the forecast stands out
export const AXIS = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
export const GRID = "var(--viz-grid)";
export const TOOLTIP = {
  contentStyle: { backgroundColor: "hsl(var(--card))", border: "0.5px solid var(--separator)", borderRadius: 10, fontSize: 12, boxShadow: "0 4px 16px rgb(0 0 0 / 0.08)" },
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

/** A titled chart or table inside a Group (the one box). */
export function ChartGroup({
  title, note, children, className, flush, tour,
}: { title: string; note?: React.ReactNode; children: React.ReactNode; className?: string; flush?: boolean; tour?: string }) {
  return (
    <Group padded={!flush} className={className} tour={tour}>
      <div className={cn(flush && "px-4 pt-4", "mb-3")}>
        <p className="text-callout font-medium text-foreground">{title}</p>
        {note && <p className="mt-0.5 text-subhead leading-relaxed text-muted-foreground">{note}</p>}
      </div>
      {children}
    </Group>
  );
}

/** Beats / no better than the baseline, as an icon plus a word. */
export function BaselineVerdict({ beats }: { beats: boolean | null | undefined }) {
  if (beats === true) {
    return <span className="inline-flex items-center gap-1 text-subhead font-medium text-success"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Beats baseline</span>;
  }
  if (beats === false) {
    return <span className="inline-flex items-center gap-1 text-subhead font-medium text-destructive"><AlertTriangle className="h-3.5 w-3.5" aria-hidden />No better than baseline</span>;
  }
  return <span className="inline-flex items-center gap-1 text-subhead font-medium text-muted-foreground"><MinusCircle className="h-3.5 w-3.5" aria-hidden />Not comparable</span>;
}

function primaryKeys(evaluation: ModelEvaluation) {
  return evaluation.task === "classification" ? (["f1_macro", "accuracy"] as const) : (["r2", "rmse"] as const);
}

/** The primary score against the baseline, sized for the inspector (fixed width, no container queries). */
export function PrimaryScore({ evaluation }: { evaluation?: ModelEvaluation | null }) {
  if (!evaluation) {
    return <p className="text-subhead text-muted-foreground">Trained before full evaluation was added. Retrain it to see held-out scores and a baseline.</p>;
  }
  const [primary] = primaryKeys(evaluation);
  const v = evaluation.test[primary];
  const base = evaluation.baseline.metrics[primary];
  const diff = v != null && base != null ? v - base : null;
  const up = diff != null ? better(primary, v, base, evaluation.higher_is_better) : true;
  const unit = UNIT_METRICS.has(primary);
  return (
    <div className="space-y-2">
      <p className="text-subhead text-muted-foreground">{metricLabel(primary)} on held-out rows</p>
      <p className="flex items-baseline gap-2">
        <span className="text-[28px] font-semibold leading-none tabular-nums text-foreground">{formatMetric(primary, v)}</span>
        <span className={cn("text-subhead font-medium tabular-nums", up ? "text-success" : "text-destructive")}>
          {diff != null ? `${diff >= 0 ? "+" : ""}${formatMetric(primary, diff)}` : "—"}
        </span>
      </p>
      {unit && v != null && (
        <span className="relative block pt-1" aria-hidden="true">
          <span className="block h-1.5 overflow-hidden rounded-full bg-fill-strong">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%` }} />
          </span>
          {base != null && (
            <span
              className="absolute top-0 h-[14px] w-[2px] rounded-full"
              style={{ left: `calc(${Math.max(0, Math.min(1, base)) * 100}% - 1px)`, background: REFERENCE }}
            />
          )}
        </span>
      )}
      <p className="text-subhead text-muted-foreground">Baseline {formatMetric(primary, base)}</p>
      <BaselineVerdict beats={evaluation.versus_baseline.beats_baseline} />
    </div>
  );
}

/** Headline numbers for the Performance tab: the primary and secondary scores, CV, range and rows. */
export function EvaluationSummary({ evaluation }: { evaluation?: ModelEvaluation | null }) {
  if (!evaluation) {
    return (
      <Notice tone="info" title="No full evaluation">
        This model was trained before full evaluation was added. Retrain it to see held-out scores,
        cross-validation and a baseline comparison.
      </Notice>
    );
  }
  const [primary, secondary] = primaryKeys(evaluation);
  const v = evaluation.test[primary];
  const base = evaluation.baseline.metrics[primary];
  const cv = evaluation.cross_validation?.metrics[primary];
  const ci = evaluation.test_intervals?.metrics?.[primary];
  const diff = v != null && base != null ? v - base : null;
  const up = diff != null ? better(primary, v, base, evaluation.higher_is_better) : true;
  const v2 = evaluation.test[secondary];
  const base2 = evaluation.baseline.metrics[secondary];
  const cv2 = evaluation.cross_validation?.metrics[secondary];
  const total = evaluation.split.test_rows + evaluation.split.train_rows;

  return (
    <div className="space-y-3" data-tour="model-summary">
      <MetricStrip>
        <Metric
          label={`${metricLabel(primary)}, held-out`}
          value={formatMetric(primary, v)}
          tone={diff == null ? undefined : up ? "success" : "destructive"}
          detail={<>{diff != null ? `${diff >= 0 ? "+" : ""}${formatMetric(primary, diff)}` : "—"} vs baseline {formatMetric(primary, base)}</>}
        />
        <Metric
          label={metricLabel(secondary)}
          value={formatMetric(secondary, v2)}
          detail={<>Baseline {formatMetric(secondary, base2)}{cv2 ? ` · CV ${formatMetric(secondary, cv2.mean)} ± ${formatMetric(secondary, cv2.std)}` : ""}</>}
        />
        <Metric
          label="Cross-validation"
          value={cv ? formatMetric(primary, cv.mean) : "—"}
          detail={
            <>
              {cv ? `± ${formatMetric(primary, cv.std)} over ${evaluation.cross_validation?.folds ?? 0} folds` : "Not run"}
              <span className="block">{ci ? `${Math.round(ci.level * 100)}% range ${formatMetric(primary, ci.low)} – ${formatMetric(primary, ci.high)}` : "Range —"}</span>
            </>
          }
        />
        <Metric
          label="Held-out rows"
          value={evaluation.split.test_rows.toLocaleString()}
          detail={`of ${total.toLocaleString()}`}
        />
      </MetricStrip>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1" data-tour="model-baseline">
        <BaselineVerdict beats={evaluation.versus_baseline.beats_baseline} />
        <p className="text-subhead text-muted-foreground">
          Baseline: {evaluation.baseline.description}. {evaluation.split.strategy.charAt(0).toUpperCase() + evaluation.split.strategy.slice(1)} split,{" "}
          {evaluation.split.train_rows.toLocaleString()} rows for training.
        </p>
      </div>
    </div>
  );
}

/* ── Tab content ─────────────────────────────────────────────────────── */

function MetricsTable({ evaluation }: { evaluation: ModelEvaluation }) {
  const cv = evaluation.cross_validation;
  const keys = Object.keys(evaluation.test);
  const intervals = evaluation.test_intervals?.metrics;
  return (
    <Section
      tour="model-scores"
      title="Scores"
      description={`Test: the ${evaluation.split.test_rows} held-out rows. Cross-validation: mean ± spread over ${cv?.folds ?? 0} folds of the training rows. Baseline: ${evaluation.baseline.description.toLowerCase()}.`}
    >
      <Group>
        <Table>
          <thead>
            <tr>
              <Th>Metric</Th>
              <Th align="right">Test</Th>
              {intervals && <Th align="right">95% range</Th>}
              <Th align="right">Cross-validation</Th>
              <Th align="right">Baseline</Th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => {
              const v = evaluation.test[key];
              const b = evaluation.baseline.metrics[key];
              const c = cv?.metrics[key];
              const higher = evaluation.higher_is_better[key];
              const worse = b != null && v != null && !better(key, v, b, evaluation.higher_is_better);
              return (
                <tr key={key}>
                  <Td>
                    {metricLabel(key)}
                    <span className="ml-1 text-muted-foreground">{higher === undefined ? "" : higher ? "↑" : "↓"}</span>
                  </Td>
                  <Td align="right" className={cn(worse && "text-destructive")}>
                    {formatMetric(key, v)}
                    {worse && <span className="sr-only"> (no better than the baseline)</span>}
                  </Td>
                  {intervals && (
                    <Td align="right" className="text-muted-foreground">
                      {intervals[key] ? `${formatMetric(key, intervals[key].low)} – ${formatMetric(key, intervals[key].high)}` : "—"}
                    </Td>
                  )}
                  <Td align="right" className="text-muted-foreground">
                    {c ? `${formatMetric(key, c.mean)} ± ${formatMetric(key, c.std)}` : "—"}
                  </Td>
                  <Td align="right" className="text-muted-foreground">{formatMetric(key, b)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Group>
      <p className="text-subhead text-muted-foreground">
        ↑ higher is better · ↓ lower is better · red: no better than the baseline
        {intervals && " · 95% range: where the test score could land on another test sample of the same size (bootstrap)"}
      </p>
    </Section>
  );
}

function ConfusionMatrix({ labels, matrix }: { labels: string[]; matrix: number[][] }) {
  return (
    <ChartGroup tour="model-confusion" title="Confusion matrix" note="Rows: actual class. Columns: predicted class. Shading: share of each actual class.">
      <div className="overflow-x-auto">
        <table className="border-separate text-subhead" style={{ borderSpacing: 2 }}>
          <thead>
            <tr>
              <th className="p-1 text-left font-medium text-muted-foreground">actual ↓ / predicted →</th>
              {labels.map((l) => <th key={l} className="max-w-[90px] truncate p-1 font-medium text-muted-foreground">{l}</th>)}
            </tr>
          </thead>
          <tbody>
            {matrix.map((row, i) => {
              const total = row.reduce((a, b) => a + b, 0) || 1;
              return (
                <tr key={labels[i]}>
                  <th className="max-w-[120px] truncate p-1 pr-3 text-left font-medium text-muted-foreground">{labels[i]}</th>
                  {row.map((n, j) => {
                    const share = n / total;
                    return (
                      <td
                        key={j}
                        title={`Actual ${labels[i]}, predicted ${labels[j]}: ${n} (${(share * 100).toFixed(1)}% of ${labels[i]})`}
                        className="h-10 min-w-[56px] rounded-[6px] text-center tabular-nums"
                        style={{
                          background: `color-mix(in oklab, var(--viz-series-1) ${Math.round(share * 85)}%, transparent)`,
                          color: share > 0.55 ? "hsl(var(--primary-foreground))" : undefined,
                          outline: i === j ? "1px solid var(--separator)" : undefined,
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
    </ChartGroup>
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
        <CartesianGrid stroke={GRID} />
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
    <Section
      tour="model-charts"
      title="Charts"
      description={classes.length > 1 ? "Curves are for one class versus the rest." : "Held-out rows."}
      actions={classes.length > 1 && (
        <NativeSelect data-tour="model-charts-class" className="h-8 w-auto" aria-label="Curves for class" value={current} onChange={(e) => setSelected(e.target.value)}>
          {classes.map((c) => <option key={c} value={c}>Class {c}</option>)}
        </NativeSelect>
      )}
    >
      <div className="grid gap-4 @3xl:grid-cols-2">
        {roc && (
          <ChartGroup
            tour="model-roc"
            title={`ROC curve · ${roc.label}`}
            note={`Area under the curve: ${formatMetric("roc_auc", evaluation.test.roc_auc)}${isMulti ? " (macro average over classes)" : ""}. Dashed line: random guessing.`}
          >
            <CurveChart
              name="Model"
              xLabel="False positive rate" yLabel="True positive rate"
              points={roc.fpr.map((x, i) => ({ x, y: roc.tpr[i] }))}
              reference={[{ x: 0, y: 0 }, { x: 1, y: 1 }]}
            />
          </ChartGroup>
        )}
        {pr && (
          <ChartGroup
            tour="model-pr"
            title={`Precision–recall · ${pr.label}`}
            note={`Dashed line: share of rows that are ${pr.label} (${(pr.prevalence * 100).toFixed(1)}%), what guessing achieves.`}
          >
            <CurveChart
              name="Model"
              xLabel="Recall" yLabel="Precision"
              points={pr.recall.map((x, i) => ({ x, y: pr.precision[i] }))}
              reference={[{ x: 0, y: pr.prevalence }, { x: 1, y: pr.prevalence }]}
            />
          </ChartGroup>
        )}
        {cal && cal.points.length > 0 && (
          <ChartGroup
            tour="model-calibration"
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
          </ChartGroup>
        )}
        {plots.per_class && (
          <ChartGroup tour="model-per-class" title="Per class" note="Support: number of held-out rows of that class." flush>
            <Table>
              <thead>
                <tr>
                  <Th>Class</Th>
                  <Th align="right">Precision</Th>
                  <Th align="right">Recall</Th>
                  <Th align="right">F1</Th>
                  <Th align="right">Support</Th>
                </tr>
              </thead>
              <tbody>
                {plots.per_class.map((c) => (
                  <tr key={c.label}>
                    <Td className="max-w-[140px] truncate">{c.label}</Td>
                    <Td align="right">{c.precision.toFixed(3)}</Td>
                    <Td align="right">{c.recall.toFixed(3)}</Td>
                    <Td align="right">{c.f1.toFixed(3)}</Td>
                    <Td align="right">{c.support}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </ChartGroup>
        )}
      </div>
      {plots.confusion_matrix && <ConfusionMatrix {...plots.confusion_matrix} />}
    </Section>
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
        <Section
          tour="model-ranges"
          title="Prediction ranges"
          description={`Each prediction comes with a range that should contain the true value at the stated rate. Widths come from ${conformal.calibration_rows} out-of-fold errors (${conformal.method}); coverage is checked on the held-out rows.`}
        >
          <Group>
            <Table>
              <thead>
                <tr>
                  <Th>Target coverage</Th>
                  <Th align="right">Range</Th>
                  <Th align="right">Achieved on test rows</Th>
                </tr>
              </thead>
              <tbody>
                {conformal.levels.map((l) => (
                  <tr key={l.level}>
                    <Td className="tabular-nums">{Math.round(l.level * 100)}%</Td>
                    <Td align="right">prediction ± {fmt(l.half_width)}</Td>
                    <Td align="right">{l.test_coverage == null ? "—" : `${(l.test_coverage * 100).toFixed(1)}%`}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Group>
        </Section>
      )}
      <Section tour="model-regression-charts" title="Charts" description="Held-out rows.">
        <div className="grid gap-4 @3xl:grid-cols-2">
          <ChartGroup tour="model-scatter" title="Predicted vs actual" note="Dashed line: perfect predictions.">
            <ResponsiveContainer width="100%" height={260}>
              <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
                <CartesianGrid stroke={GRID} />
                <XAxis type="number" dataKey="actual" name="Actual" domain={[lo, hi]} ticks={axis.ticks} tick={AXIS} tickFormatter={fmt} label={{ value: "Actual", position: "insideBottom", offset: -10, style: AXIS }} />
                <YAxis type="number" dataKey="predicted" name="Predicted" domain={[lo, hi]} ticks={axis.ticks} tick={AXIS} tickFormatter={fmt} width={52} />
                <Tooltip {...TOOLTIP} cursor={{ strokeDasharray: "3 3" }} formatter={(v: number) => fmt(v)} />
                <ReferenceLine segment={[{ x: lo, y: lo }, { x: hi, y: hi }]} stroke={REFERENCE} strokeDasharray="4 4" />
                <Scatter data={scatter} fill={SERIES} fillOpacity={0.6} isAnimationActive={false} />
              </ScatterChart>
            </ResponsiveContainer>
          </ChartGroup>
          <ChartGroup tour="model-residuals" title="Residuals vs predicted" note="Error (actual − predicted). A pattern or funnel shape means the model is systematically off somewhere.">
            <ResponsiveContainer width="100%" height={260}>
              <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
                <CartesianGrid stroke={GRID} />
                <XAxis type="number" dataKey="predicted" name="Predicted" domain={["auto", "auto"]} tick={AXIS} tickFormatter={fmt} label={{ value: "Predicted", position: "insideBottom", offset: -10, style: AXIS }} />
                <YAxis type="number" dataKey="residual" name="Residual" tick={AXIS} tickFormatter={fmt} width={52} />
                <Tooltip {...TOOLTIP} cursor={{ strokeDasharray: "3 3" }} formatter={(v: number) => fmt(v)} />
                <ReferenceLine y={0} stroke={REFERENCE} strokeDasharray="4 4" />
                <Scatter data={scatter} fill={SERIES} fillOpacity={0.6} isAnimationActive={false} />
              </ScatterChart>
            </ResponsiveContainer>
          </ChartGroup>
          {hist.length > 0 && (
            <ChartGroup
              tour="model-residual-hist"
              title="Residual distribution"
              note={plots.residual_summary ? `Mean ${fmt(plots.residual_summary.mean)} (near 0 means no overall bias), spread ${fmt(plots.residual_summary.std)}.` : undefined}
              className="@3xl:col-span-2"
            >
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={hist} margin={{ top: 8, right: 12, bottom: 18, left: 0 }} barCategoryGap={2}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="bin" tick={AXIS} tickFormatter={fmt} minTickGap={28} label={{ value: "Residual", position: "insideBottom", offset: -10, style: AXIS }} />
                  <YAxis tick={AXIS} width={36} allowDecimals={false} />
                  <Tooltip {...TOOLTIP} formatter={(v: number) => [v, "Rows"]} labelFormatter={(b: number) => `around ${fmt(b)}`} />
                  <Bar dataKey="count" fill={SERIES} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </ChartGroup>
          )}
        </div>
      </Section>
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
    <Section
      tour="model-forecast"
      title={forecast.series ? `Forecast: ${forecast.series}` : "Forecast"}
      description={`Each forecast uses only values known ${steps} earlier${forecast.series ? " (and values known ahead)" : ""}. The test period shows how those forecasts did against what happened${
        futureStart ? `; after it come the next ${steps}` : ""}.${forecast.series ? " Shown: the longest series; the scores cover every series." : ""}`}
    >
      <Group padded>
        <div className="mb-2 flex flex-wrap items-center gap-4 text-subhead text-muted-foreground" aria-hidden>
          <span className="flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" stroke={ACTUAL} strokeWidth="2" /></svg>Actual</span>
          <span className="flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" stroke={SERIES} strokeWidth="2" strokeDasharray="4 3" /></svg>Forecast</span>
          <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: SERIES, opacity: 0.18 }} />90% range</span>
        </div>
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={data} margin={{ top: 16, right: 12, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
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
      </Group>
    </Section>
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

/** The Performance tab's evaluation sections: scores, charts, diagnostics. */
export function EvaluationSection({ evaluation }: { evaluation?: ModelEvaluation | null }) {
  if (!evaluation) {
    return (
      <Group>
        <EmptyState
          title="No detailed evaluation"
          description="Retrain this model to get held-out scores, cross-validation, a baseline comparison and charts."
        />
      </Group>
    );
  }
  return (
    <>
      <MetricsTable evaluation={evaluation} />
      {evaluation.task === "classification"
        ? <ClassificationCharts evaluation={evaluation} />
        : <RegressionCharts evaluation={evaluation} />}
      <DiagnosticsSection evaluation={evaluation} />
    </>
  );
}
