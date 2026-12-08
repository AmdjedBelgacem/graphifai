"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Section, Group, Metric, MetricStrip, Notice, Tag } from "@/components/workbench";
import { AXIS, GRID, REFERENCE, SERIES, TOOLTIP } from "./EvaluationSection";

/* Shape written by backend/app/services/tuning.py */
export interface TuningSummary {
  metric?: string;
  folds?: number;
  trials?: number;
  requested_trials?: number;
  seconds?: number;
  default_cv_score?: number;
  best_cv_score?: number;
  improved?: boolean;
  best_params?: Record<string, unknown>;
  fixed?: string[];
  history?: Array<{ trial: number; score: number; best: number }>;
  note?: string;
  skipped?: string;
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return "none";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : Number(v.toPrecision(4)).toString();
  return String(v);
}

/** Hyperparameter tuning (Optuna) summary for the Performance tab. */
export function TuningSection({ tuning }: { tuning?: TuningSummary | null }) {
  if (!tuning) return null;
  if (tuning.skipped) {
    return (
      <Section tour="model-tuning" title="Hyperparameter tuning">
        <Notice tone="info">Hyperparameter tuning skipped: {tuning.skipped}.</Notice>
      </Section>
    );
  }
  const history = tuning.history ?? [];
  const params = Object.entries(tuning.best_params ?? {});
  return (
    <Section
      tour="model-tuning"
      title="Hyperparameter tuning"
      description={`${tuning.trials} of ${tuning.requested_trials} tries in ${tuning.seconds}s, each scored by ${tuning.folds}-fold cross-validation (${tuning.metric}) on the training rows. ${tuning.note ?? ""}`}
      actions={<Tag tone={tuning.improved ? "primary" : "neutral"}>{tuning.improved ? "Tuned settings used" : "Defaults kept"}</Tag>}
    >
      <MetricStrip className="@2xl:grid-cols-2 @4xl:max-w-xl">
        <Metric label="Defaults (CV)" value={fmt(tuning.default_cv_score)} />
        <Metric label="Best try (CV)" value={fmt(tuning.best_cv_score)} />
      </MetricStrip>

      {history.length > 1 && (
        <Group padded>
          <p className="mb-2 text-subhead text-muted-foreground">Each try (dots) and the best {tuning.metric} so far (line); dashed: the defaults</p>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={history} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="trial" tick={AXIS} tickLine={false} axisLine={false} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} width={48} domain={["auto", "auto"]}
                  tickFormatter={(v: number) => fmt(v)} />
                <Tooltip
                  {...TOOLTIP}
                  formatter={(v: number, name: string) => [fmt(v), name === "best" ? "best so far" : "this try"]}
                  labelFormatter={(l) => `Try ${l}`}
                />
                {tuning.default_cv_score !== undefined && (
                  <ReferenceLine y={tuning.default_cv_score} stroke={REFERENCE} strokeDasharray="4 4" />
                )}
                <Line type="linear" dataKey="score" stroke="none" dot={{ r: 2.5, fill: SERIES, fillOpacity: 0.45, strokeWidth: 0 }}
                  activeDot={{ r: 4 }} isAnimationActive={false} />
                <Line type="stepAfter" dataKey="best" stroke={SERIES} strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Group>
      )}

      {params.length > 0 && (
        <Group padded>
          <p className="mb-2 text-callout font-medium text-foreground">Settings used</p>
          <dl className="grid gap-x-6 gap-y-1.5 @xl:grid-cols-2 @3xl:grid-cols-3">
            {params.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2 text-subhead">
                <dt className="truncate font-mono text-muted-foreground">{k}</dt>
                <dd className="font-medium tabular-nums text-foreground">{fmt(v)}</dd>
              </div>
            ))}
          </dl>
          {!!tuning.fixed?.length && (
            <p className="mt-2 text-subhead text-muted-foreground">Kept as you set them: {tuning.fixed.join(", ")}.</p>
          )}
        </Group>
      )}
    </Section>
  );
}
