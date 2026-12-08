"use client";

import * as React from "react";
import { Loader2, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Group, NativeSelect, Notice, Section, Tag, TextInput } from "@/components/workbench";
import { usePlatform } from "@/lib/platform";
import {
  type CompetitionSpec,
  type MetricInfo,
  type Output,
  type Scheme,
  OUTPUT_LABEL,
  SCHEME_LABEL,
  SOURCE_LABEL,
} from "./shared";

export interface RunSettings {
  time_budget: number;
  folds: number;
}

const BUDGETS = [
  [60, "1 minute"],
  [120, "2 minutes"],
  [150, "2½ minutes"],
  [300, "5 minutes"],
  [600, "10 minutes"],
  [1200, "20 minutes"],
  [1800, "30 minutes"],
  [2700, "45 minutes"],
] as const;

function Source({ of }: { of?: string }) {
  if (!of) return null;
  return <Tag tone={of === "default" ? "warning" : of === "ai" ? "primary" : "neutral"}>{SOURCE_LABEL[of] ?? of}</Tag>;
}

/**
 * The confirmation card: every choice read from the brief and files, editable, before anything runs.
 * `onRun(spec, settings)` saves the spec and starts the run; errors from the API are shown by the page.
 */
export function SetupForm({
  initial,
  settings: initialSettings,
  metrics,
  canRun,
  running,
  onRun,
  onReread,
  rereading,
}: {
  initial: CompetitionSpec;
  settings?: Partial<RunSettings>;
  metrics: MetricInfo[];
  canRun: boolean;
  running: boolean;
  onRun: (spec: Partial<CompetitionSpec>, settings: RunSettings) => void;
  onReread: () => void;
  rereading: boolean;
}) {
  const [spec, setSpec] = React.useState<CompetitionSpec>(initial);
  const [settings, setSettings] = React.useState<RunSettings>({
    time_budget: initialSettings?.time_budget ?? 600,
    folds: initialSettings?.folds ?? 5,
  });
  // The hosted test deployment caps a run so it fits in one function call; the API lowers larger values too.
  const platform = usePlatform();
  const budgetMax = platform.limits.competition_time_budget_max;
  const foldsMax = platform.limits.competition_folds_max;
  const budgets = BUDGETS.filter(([v]) => (platform.hosted ? v <= budgetMax : v >= 300));
  React.useEffect(() => {
    setSettings((s) => ({ ...s, time_budget: Math.min(s.time_budget, budgetMax), folds: Math.min(s.folds, foldsMax) }));
  }, [budgetMax, foldsMax]);

  React.useEffect(() => setSpec(initial), [initial]);

  const files = spec.files ?? {};
  const train = files.train?.columns ?? [];
  const test = files.test?.columns ?? [];
  const sample = files.sample?.columns;
  const onlyInTrain = train.filter((c) => !test.includes(c));
  const metric = metrics.find((m) => m.key === spec.metric);
  const task = metric?.task ?? spec.task;
  const outputs: Output[] = task === "regression" ? ["value"] : ["label", "probability", "probabilities", "ranked"];
  const set = <K extends keyof CompetitionSpec>(key: K, value: CompetitionSpec[K]) => setSpec((s) => ({ ...s, [key]: value }));
  const setValidation = (patch: Partial<CompetitionSpec["validation"]>) =>
    setSpec((s) => ({ ...s, validation: { ...s.validation, ...patch } }));

  function onMetric(key: string) {
    const m = metrics.find((x) => x.key === key);
    setSpec((s) => {
      let output = s.output;
      if (m?.task === "regression") output = "value";
      else if (m?.needs === "label") output = "label";
      else if (m?.needs === "ranked") output = "ranked";
      else if (m?.needs === "proba") output = (s.prediction_columns?.length ?? 1) > 1 ? "probabilities" : "probability";
      return { ...s, metric: key, output, k: m?.needs === "ranked" ? s.k ?? 3 : s.k };
    });
  }

  function run() {
    const { files: _f, source: _s, notes: _n, classes: _c, n_classes: _k, task: _t, ...edited } = spec;
    onRun(edited, settings);
  }

  const byTask = (t: string) => metrics.filter((m) => m.task === t);

  return (
    <div className="space-y-8">
      {(spec.notes?.length ?? 0) > 0 && (
        <div className="space-y-2">
          {spec.notes!.map((n) => (
            <Notice key={n} tone="warning" tour="competition-notes">
              {n}
            </Notice>
          ))}
        </div>
      )}
      {spec.summary && (
        <Notice tone="info" title={spec.title || "From the brief"} tour="competition-summary">
          {spec.summary}
        </Notice>
      )}

      <Section
        tour="competition-what"
        title="What to predict"
        description="Read from the files and the brief. Check each choice; change any that's wrong."
        actions={
          <Button size="sm" variant="ghost" onClick={onReread} disabled={rereading} data-tour="competition-reread">
            {rereading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
            Read again
          </Button>
        }
      >
        <div className="grid gap-4 @2xl:grid-cols-2">
          <Field label={<span className="inline-flex items-center gap-2">Column to predict <Source of={spec.source?.target} /></span>} htmlFor="spec-target" tour="competition-target"
                 hint="In the training file, not in the test file.">
            <NativeSelect id="spec-target" value={spec.target ?? ""} onChange={(e) => set("target", e.target.value || null)}>
              <option value="">Choose a column</option>
              {(onlyInTrain.length ? onlyInTrain : train).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={<span className="inline-flex items-center gap-2">Row id <Source of={spec.source?.id_column} /></span>} htmlFor="spec-id" tour="competition-id"
                 hint="Identifies each test row in the submission.">
            <NativeSelect id="spec-id" value={spec.id_column ?? ""} onChange={(e) => set("id_column", e.target.value || null)}>
              <option value="">Choose a column</option>
              {test.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={<span className="inline-flex items-center gap-2">Metric <Source of={spec.source?.metric} /></span>} htmlFor="spec-metric" tour="competition-metric"
                 hint={metric ? `${metric.higher_is_better ? "Higher" : "Lower"} is better. Every model is chosen and tuned on it.` : "How the leaderboard scores submissions."}>
            <NativeSelect id="spec-metric" value={spec.metric ?? ""} onChange={(e) => onMetric(e.target.value)}>
              <option value="">Choose a metric</option>
              <optgroup label="Numbers">
                {byTask("regression").map((m) => (
                  <option key={m.key} value={m.key}>{m.label}</option>
                ))}
              </optgroup>
              <optgroup label="Classes">
                {byTask("classification").map((m) => (
                  <option key={m.key} value={m.key}>{m.label}</option>
                ))}
              </optgroup>
            </NativeSelect>
          </Field>
          <Field label="Submission format" htmlFor="spec-output" tour="competition-format"
                 hint={spec.prediction_columns?.length ? `Columns: ${[spec.id_column, ...spec.prediction_columns].filter(Boolean).join(", ")}` : undefined}>
            <NativeSelect id="spec-output" value={spec.output ?? ""} onChange={(e) => set("output", (e.target.value || null) as Output | null)}>
              <option value="">Choose a format</option>
              {outputs.map((o) => (
                <option key={o} value={o}>{OUTPUT_LABEL[o]}</option>
              ))}
            </NativeSelect>
          </Field>
          {spec.output === "ranked" && (
            <Field label="How many classes per row (k)" htmlFor="spec-k">
              <TextInput id="spec-k" type="number" min={1} max={50} value={spec.k ?? 3}
                         onChange={(e) => set("k", Math.max(1, Math.min(50, Number(e.target.value) || 3)))} />
            </Field>
          )}
          {spec.output === "probability" && (spec.classes?.length ?? 0) > 0 && (
            <Field label="Probability of" htmlFor="spec-positive" tour="competition-positive" hint="The class whose probability is submitted.">
              <NativeSelect id="spec-positive" value={spec.positive_class ?? ""} onChange={(e) => set("positive_class", e.target.value || null)}>
                {spec.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </NativeSelect>
            </Field>
          )}
          {!sample && (
            <Field label="Prediction column" htmlFor="spec-pred" hint="No sample submission: name the column to write.">
              <TextInput id="spec-pred" value={spec.prediction_columns?.[0] ?? spec.target ?? ""}
                         onChange={(e) => set("prediction_columns", [e.target.value])} />
            </Field>
          )}
        </div>
      </Section>

      <Section tour="competition-validation" title="Validation" description="How rows are split into folds. Automatic matches the test file: groups it hasn't seen stay together, a later period is validated on earlier rows.">
        <div className="grid gap-4 @2xl:grid-cols-2">
          <Field label="Folds" htmlFor="spec-scheme">
            <NativeSelect id="spec-scheme" value={spec.validation?.scheme ?? "auto"}
                          onChange={(e) => setValidation({ scheme: e.target.value as Scheme })}>
              {(Object.keys(SCHEME_LABEL) as Scheme[]).map((s) => (
                <option key={s} value={s}>{SCHEME_LABEL[s]}</option>
              ))}
            </NativeSelect>
          </Field>
          {spec.validation?.scheme === "group" && (
            <Field label="Group column" htmlFor="spec-group" hint="Rows with the same value never share a fold.">
              <NativeSelect id="spec-group" value={spec.validation.group_column ?? ""} onChange={(e) => setValidation({ group_column: e.target.value || null })}>
                <option value="">Choose a column</option>
                {train.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </NativeSelect>
            </Field>
          )}
          {spec.validation?.scheme === "time" && (
            <Field label="Date column" htmlFor="spec-time" hint="Each fold is validated on later rows than it trains on.">
              <NativeSelect id="spec-time" value={spec.validation.time_column ?? ""} onChange={(e) => setValidation({ time_column: e.target.value || null })}>
                <option value="">Choose a column</option>
                {train.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </NativeSelect>
            </Field>
          )}
        </div>
      </Section>

      <Section tour="competition-run" title="Run" description="The search stops at the time limit; the final refit and the submission come on top.">
        {platform.hosted && (
          <Notice>
            This is a test deployment: a run searches for at most {Math.round(budgetMax / 60 * 10) / 10} minutes and must
            finish within {Math.round((platform.limits.job_seconds_max ?? 270) / 60 * 10) / 10} minutes, so keep files small.
          </Notice>
        )}
        <Group padded>
          <div className="grid gap-4 @2xl:grid-cols-[1fr_1fr_auto] @2xl:items-end">
            <Field label="Search time" htmlFor="run-budget" tour="competition-budget">
              <NativeSelect id="run-budget" value={settings.time_budget}
                            onChange={(e) => setSettings((s) => ({ ...s, time_budget: Number(e.target.value) }))}>
                {budgets.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Cross-validation folds" htmlFor="run-folds" tour="competition-folds">
              <NativeSelect id="run-folds" value={settings.folds}
                            onChange={(e) => setSettings((s) => ({ ...s, folds: Number(e.target.value) }))}>
                {[3, 5, 10].filter((f) => f <= foldsMax).map((f) => (
                  <option key={f} value={f}>{f} folds</option>
                ))}
              </NativeSelect>
            </Field>
            <Button onClick={run} disabled={!canRun || running} className="w-full @2xl:w-auto" data-tour="competition-build">
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              {running ? "Starting…" : "Build the submission"}
            </Button>
          </div>
        </Group>
      </Section>
    </div>
  );
}
