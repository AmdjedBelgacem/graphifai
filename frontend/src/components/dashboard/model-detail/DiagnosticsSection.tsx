"use client";

import { useMemo, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, ErrorBar, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { SegmentedControl } from "@/components/motion";
import { Section, Group, Metric, MetricStrip, Notice, Table, Th, Td } from "@/components/workbench";
import {
  AXIS, ChartGroup, GRID, REFERENCE, SERIES, TOOLTIP, formatMetric, metricLabel, type ModelEvaluation,
} from "./EvaluationSection";

/* Shapes written by backend/app/services/diagnostics.py */

const TRAIN = "var(--viz-cat-2)";

function pct(v: number | null | undefined) {
  return v == null ? "—" : `${(v * 100).toFixed(1)}%`;
}

function Cutoff({ threshold }: { threshold: NonNullable<ModelEvaluation["threshold"]> }) {
  const table = threshold.table;
  const startIndex = Math.max(0, table.findIndex((r) => Math.abs(r.threshold - threshold.chosen) < 1e-9));
  const [index, setIndex] = useState(startIndex);
  const row = table[index] ?? threshold.at_chosen;
  const chosenByUser = threshold.chosen_by === "user";
  return (
    <Section
      tour="model-cutoff"
      title="Yes/no cut-off"
      description={
        chosenByUser
          ? `Set to ${threshold.value.toFixed(2)} when training. Every prediction path uses it.`
          : `The model predicts the second class when its probability is at least ${threshold.value.toFixed(2)}. ` +
            `Chosen on out-of-fold predictions of the training rows (${threshold.chosen_by}); ` +
            `out-of-fold F1 ${formatMetric("f1_macro", threshold.oof_at_default)} at 0.50 → ` +
            `${formatMetric("f1_macro", threshold.oof_at_value)} at the chosen value.`
      }
    >
      <div className="space-y-2">
        <label className="block text-subhead text-muted-foreground" htmlFor="cutoff-slider">
          Explore other cut-offs on the test rows (does not change the model):{" "}
          <span className="font-medium tabular-nums text-foreground">{row.threshold.toFixed(2)}</span>
        </label>
        <input
          id="cutoff-slider" data-tour="model-cutoff-slider" type="range" min={0} max={table.length - 1} step={1} value={index}
          onChange={(e) => setIndex(Number(e.target.value))} className="w-full accent-[var(--viz-series-1)]"
          aria-valuetext={`cut-off ${row.threshold.toFixed(2)}`}
        />
      </div>
      <MetricStrip tour="model-cutoff-metrics" className="grid-cols-1 @md:grid-cols-3 @2xl:grid-cols-3">
        <Metric label="Precision" value={pct(row.precision)} detail="of rows flagged, share truly positive" />
        <Metric label="Recall" value={pct(row.recall)} detail="of true positives, share flagged" />
        <Metric label="Flagged" value={pct(row.flagged_share)} detail="share of rows predicted positive" />
      </MetricStrip>
      {Math.abs(row.threshold - threshold.chosen) > 1e-9 && (
        <p className="text-subhead text-muted-foreground">
          The model uses {threshold.chosen.toFixed(2)}. To use another cut-off, retrain with it set.
        </p>
      )}
    </Section>
  );
}

function Groups({ groups, primary }: { groups: NonNullable<ModelEvaluation["groups"]>; primary: string }) {
  const binary = groups.groups.some((g) => g.predicted_positive_rate != null);
  const ratio = groups.positive_rate_ratio;
  const warn = ratio != null && ratio < 0.8;
  const cols: [string, string, (v: number | null) => string][] = [
    ["rows", "Test rows", (v) => (v == null ? "—" : String(v))],
    [primary, metricLabel(primary), (v) => formatMetric(primary, v)],
    ...(binary
      ? ([
          ["predicted_positive_rate", "Predicted positive", pct],
          ["true_positive_rate", "True-positive rate", pct],
          ["false_positive_rate", "False-positive rate", pct],
        ] as [string, string, (v: number | null) => string][])
      : ([[groups.groups[0]?.mae !== undefined ? "mae" : "accuracy", groups.groups[0]?.mae !== undefined ? "MAE" : "Accuracy",
           (v: number | null) => formatMetric(groups.groups[0]?.mae !== undefined ? "mae" : "accuracy", v)]] as [string, string, (v: number | null) => string][])),
  ];
  return (
    <Section
      tour="model-groups"
      title={`Scores by ${groups.column}`}
      description={`How the model does for each value of ${groups.column} on the test rows. ${groups.note}${groups.left_out ? ` ${groups.left_out} group(s) left out.` : ""}`}
    >
      {warn && (
        <Notice tone="warning" title="Uneven positive rate">
          The group predicted positive least often gets it at {pct(ratio)} of the rate of the group predicted positive
          most often (under the 80% rule of thumb).
        </Notice>
      )}
      <Group>
        <Table>
          <thead>
            <tr>
              <Th>{groups.column}</Th>
              {cols.map(([k, label]) => <Th key={k} align="right">{label}</Th>)}
            </tr>
          </thead>
          <tbody>
            {groups.groups.map((g) => (
              <tr key={g.group}>
                <Td className="max-w-[180px] truncate"><span title={g.group}>{g.group}</span></Td>
                {cols.map(([k, , fmt]) => (
                  <Td key={k} align="right">{fmt(g[k] as number | null)}</Td>
                ))}
              </tr>
            ))}
            <tr>
              <Td className="text-muted-foreground">Largest gap</Td>
              {cols.map(([k, , fmt]) => (
                <Td key={k} align="right" className="text-muted-foreground">
                  {k === "rows" ? "" : fmt(groups.gaps[k] ?? null)}
                </Td>
              ))}
            </tr>
          </tbody>
        </Table>
      </Group>
    </Section>
  );
}

function LearningCurve({ curve }: { curve: NonNullable<ModelEvaluation["learning_curve"]> }) {
  const data = curve.points.map((p) => ({ rows: p.rows, Test: p.test, Training: p.train }));
  return (
    <ChartGroup
      tour="model-learning-curve"
      title="Learning curve"
      note={
        `${metricLabel(curve.metric)} on the test rows after training on a growing share of the training rows. ` +
        (curve.still_improving == null ? "" : curve.still_improving
          ? "Still rising at the end: more data would likely help."
          : "Flat at the end: more rows of the same kind are unlikely to help much.")
      }
    >
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
          <CartesianGrid stroke={GRID} />
          <XAxis dataKey="rows" type="number" domain={["dataMin", "dataMax"]} tick={AXIS}
                 label={{ value: "training rows", position: "insideBottom", offset: -10, style: AXIS }} />
          <YAxis tick={AXIS} width={56} domain={["auto", "auto"]} />
          <Tooltip {...TOOLTIP} formatter={(v: number, name: string) => [formatMetric(curve.metric, v), name]}
                   labelFormatter={(r: number) => `${r} training rows`} />
          <Legend verticalAlign="top" height={24} iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
          <Line dataKey="Training" stroke={TRAIN} strokeWidth={2} isAnimationActive={false}
                dot={{ r: 4, fill: TRAIN, stroke: "hsl(var(--card))", strokeWidth: 2 }} />
          <Line dataKey="Test" stroke={SERIES} strokeWidth={2} isAnimationActive={false}
                dot={{ r: 4, fill: SERIES, stroke: "hsl(var(--card))", strokeWidth: 2 }} />
        </LineChart>
      </ResponsiveContainer>
    </ChartGroup>
  );
}

function Permutation({ perm }: { perm: NonNullable<ModelEvaluation["permutation_importance"]> }) {
  const data = perm.features.slice(0, 15).map((f) => ({ feature: f.feature, drop: f.mean, std: f.std }));
  const height = Math.max(160, data.length * 26 + 40);
  return (
    <ChartGroup
      tour="model-permutation"
      title="Permutation importance"
      note={`How much test ${metricLabel(perm.metric)} drops when one input column is shuffled (${perm.repeats} shuffles; whiskers show the spread). Works the same for every algorithm. Near zero or below: the model doesn't rely on the column.`}
    >
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
          <CartesianGrid stroke={GRID} horizontal={false} />
          <XAxis type="number" tick={AXIS} />
          <YAxis type="category" dataKey="feature" tick={AXIS} width={130} interval={0} />
          <Tooltip {...TOOLTIP} formatter={(v: number, _n, item: any) =>
            [`${v.toFixed(4)} ± ${Number(item?.payload?.std ?? 0).toFixed(4)}`, "score drop"]} />
          <Bar dataKey="drop" fill={SERIES} radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false}>
            <ErrorBar dataKey="std" width={4} stroke="hsl(var(--muted-foreground))" direction="x" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartGroup>
  );
}

function PartialDependence({ pd }: { pd: NonNullable<ModelEvaluation["partial_dependence"]> }) {
  const [selected, setSelected] = useState(pd.features[0]?.feature);
  const current = pd.features.find((f) => f.feature === selected) ?? pd.features[0];
  const data = useMemo(() => current
    ? current.values.map((v, i) => ({
        x: v,
        average: current.average[i],
        ...Object.fromEntries(current.ice.map((line, j) => [`row${j}`, line[i]])),
      }))
    : [], [current]);
  if (!current) return null;
  return (
    <ChartGroup
      tour="model-partial-dependence"
      title="Partial dependence"
      note={`Average ${pd.output} as ${current.feature} changes, all else as in each row (thin lines: ${current.ice.length} individual rows).`}
    >
      <div className="mb-3 overflow-x-auto">
        <SegmentedControl<string>
          ariaLabel="Feature"
          size="sm"
          value={current.feature}
          onChange={setSelected}
          options={pd.features.map((f) => ({ value: f.feature, label: f.feature }))}
        />
      </div>
      <ResponsiveContainer width="100%" height={260}>
        {current.kind === "numeric" ? (
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
            <CartesianGrid stroke={GRID} />
            <XAxis dataKey="x" type="number" domain={["dataMin", "dataMax"]} tick={AXIS}
                   label={{ value: current.feature, position: "insideBottom", offset: -10, style: AXIS }} />
            <YAxis tick={AXIS} width={56} domain={["auto", "auto"]} />
            <Tooltip {...TOOLTIP} formatter={(v: number, name: string) => name === "average" ? [v.toFixed(4), "average"] : [null, null]}
                     labelFormatter={(x: number) => `${current.feature} = ${Number(x).toPrecision(4)}`} />
            {current.ice.map((_, j) => (
              <Line key={j} dataKey={`row${j}`} stroke={REFERENCE} strokeOpacity={0.35} strokeWidth={1} dot={false}
                    isAnimationActive={false} legendType="none" activeDot={false} />
            ))}
            <Line dataKey="average" stroke={SERIES} strokeWidth={2.5} dot={false} isAnimationActive={false} />
          </LineChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="x" tick={AXIS} interval={0} />
            <YAxis tick={AXIS} width={56} domain={["auto", "auto"]} />
            <Tooltip {...TOOLTIP} formatter={(v: number) => [v.toFixed(4), "average"]} />
            <Bar dataKey="average" fill={SERIES} radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </ChartGroup>
  );
}

/** Cut-off, learning curve, permutation importance, partial dependence, scores by group. */
export function DiagnosticsSection({ evaluation }: { evaluation: ModelEvaluation }) {
  const { threshold, groups, learning_curve, permutation_importance, partial_dependence } = evaluation;
  const hasPerm = !!permutation_importance && permutation_importance.features?.length > 0;
  const hasPd = !!partial_dependence && partial_dependence.features?.length > 0;
  const hasCharts = !!learning_curve || hasPerm || hasPd;
  if (!threshold && !groups && !hasCharts) return null;
  return (
    <>
      {threshold && <Cutoff threshold={threshold} />}
      {hasCharts && (
        <Section tour="model-diagnostics" title="Diagnostics" description="Would more data help, which columns the model relies on, and how it responds to them.">
          <div className="grid gap-4 @3xl:grid-cols-2">
            {learning_curve && <LearningCurve curve={learning_curve} />}
            {hasPerm && <Permutation perm={permutation_importance!} />}
            {hasPd && <PartialDependence pd={partial_dependence!} />}
          </div>
        </Section>
      )}
      {groups && groups.groups?.length > 0 && <Groups groups={groups} primary={evaluation.primary_metric} />}
    </>
  );
}
