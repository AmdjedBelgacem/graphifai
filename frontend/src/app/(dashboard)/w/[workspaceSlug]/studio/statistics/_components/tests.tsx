"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Calculator, FlaskConical, GitCompare, Loader2, Sigma, type LucideIcon } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/motion";
import { StatResult, type StatResultData } from "@/components/dashboard/statistics/StatResult";
import { Section, Field, Metric, MetricStrip, Notice, NativeSelect, TextInput } from "@/components/workbench";

interface DatasetRow { id: string; name: string; status: string }
interface Preview { columns: string[] }
interface ModelRow { id: string; name: string; version: number; status: string; target_column: string; training_dataset_id: string }

/** The tests the Statistics section offers (list pane + /statistics/[test]). */
export const TESTS: { key: string; label: string; summary: string; description: string; icon: LucideIcon }[] = [
  {
    key: "compare",
    label: "Compare columns",
    summary: "Is one column related to another?",
    description: "Is one column related to another? The test is picked from the column types.",
    icon: Sigma,
  },
  {
    key: "ab",
    label: "A/B test",
    summary: "Did variant B beat A?",
    description: "Conversion or average outcome of two variants, from counts or a dataset.",
    icon: FlaskConical,
  },
  {
    key: "sample-size",
    label: "Sample size",
    summary: "Rows needed before a test",
    description: "How many rows each variant needs before a test can reliably detect the effect you care about.",
    icon: Calculator,
  },
  {
    key: "models",
    label: "Compare models",
    summary: "Is one model really better?",
    description: "Is one model really better, or is the gap noise? Paired on cross-validation folds.",
    icon: GitCompare,
  },
];

function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <Notice tone="destructive">
      <span role="alert">{error instanceof Error ? error.message : "Request failed"}</span>
    </Notice>
  );
}

function RunButton({ pending, disabled, onClick, label, pendingLabel }: { pending: boolean; disabled: boolean; onClick: () => void; label: string; pendingLabel: string }) {
  return (
    <div>
      <Button size="sm" variant="primary" data-tour="stat-submit" disabled={disabled} onClick={onClick}>
        {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {pending ? pendingLabel : label}
      </Button>
    </div>
  );
}

function useDatasetColumns(slug: string, datasetId: string) {
  return useQuery({
    queryKey: ["dataset-preview", datasetId],
    queryFn: () => apiClient.get<Preview>(`/workspaces/${slug}/datasets/${datasetId}/preview?rows=1`),
    enabled: !!datasetId,
  });
}

function DatasetPicker({ slug, value, onChange, id }: { slug: string; value: string; onChange: (v: string) => void; id: string }) {
  const { data } = useQuery({
    queryKey: ["datasets", slug],
    queryFn: () => apiClient.get<{ data: DatasetRow[] }>(`/workspaces/${slug}/datasets?limit=500`),
  });
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose a dataset</option>
      {(data?.data ?? []).filter((d) => d.status === "completed").map((d) => (
        <option key={d.id} value={d.id}>{d.name}</option>
      ))}
    </NativeSelect>
  );
}

function ColumnPicker({ columns, value, onChange, id, exclude }: { columns: string[]; value: string; onChange: (v: string) => void; id: string; exclude?: string }) {
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose a column</option>
      {columns.filter((c) => c !== exclude).map((c) => <option key={c} value={c}>{c}</option>)}
    </NativeSelect>
  );
}

export function CompareTest({ slug }: { slug: string }) {
  const [datasetId, setDatasetId] = useState("");
  const [column, setColumn] = useState("");
  const [by, setBy] = useState("");
  const { data: preview } = useDatasetColumns(slug, datasetId);
  const run = useMutation({
    mutationFn: () => apiClient.post<StatResultData>(`/workspaces/${slug}/statistics/compare`,
      { body: { dataset_id: datasetId, column, by } }),
  });
  const columns = preview?.columns ?? [];
  return (
    <>
      <Section
        tour="stat-compare-inputs"
        title="Inputs"
        description="Groups of numbers get Welch's t-test or ANOVA (with rank-based versions alongside), two category columns a chi-square test, two number columns a correlation. Every result has an effect size and a plain-language reading."
      >
        <div className="grid gap-4 @2xl:grid-cols-3">
          <Field tour="stat-compare-dataset" label="Dataset" htmlFor="cmp-ds"><DatasetPicker id="cmp-ds" slug={slug} value={datasetId} onChange={(v) => { setDatasetId(v); setColumn(""); setBy(""); }} /></Field>
          <Field tour="stat-compare-column" label="Column" htmlFor="cmp-col" hint="For example spend, or churn"><ColumnPicker id="cmp-col" columns={columns} value={column} onChange={setColumn} /></Field>
          <Field tour="stat-compare-by" label="Compared across" htmlFor="cmp-by" hint="For example region, or plan"><ColumnPicker id="cmp-by" columns={columns} value={by} onChange={setBy} exclude={column} /></Field>
        </div>
        <RunButton pending={run.isPending} disabled={!datasetId || !column || !by || run.isPending} onClick={() => run.mutate()} label="Run test" pendingLabel="Testing…" />
        <ErrorNote error={run.error} />
      </Section>
      {run.data && <StatResult result={run.data} />}
    </>
  );
}

export function ABTest({ slug }: { slug: string }) {
  const [source, setSource] = useState<"counts" | "dataset">("counts");
  const [counts, setCounts] = useState({ visitors_a: 1000, conversions_a: 100, visitors_b: 1000, conversions_b: 120 });
  const [datasetId, setDatasetId] = useState("");
  const [variant, setVariant] = useState("");
  const [metric, setMetric] = useState("");
  const [kind, setKind] = useState<"conversion" | "mean">("conversion");
  const [success, setSuccess] = useState("");
  const { data: preview } = useDatasetColumns(slug, datasetId);
  const run = useMutation({
    mutationFn: () => source === "counts"
      ? apiClient.post<StatResultData>(`/workspaces/${slug}/statistics/ab/counts`, { body: counts })
      : apiClient.post<StatResultData>(`/workspaces/${slug}/statistics/ab`, {
          body: { dataset_id: datasetId, variant_column: variant, metric_column: metric, kind, success_value: success || null },
        }),
  });
  const columns = preview?.columns ?? [];
  return (
    <>
      <Section
        tour="stat-ab-inputs"
        title="Inputs"
        actions={
          <SegmentedControl
            size="sm"
            ariaLabel="Data source"
            value={source}
            onChange={setSource}
            options={[
              { value: "counts", label: "Enter counts" },
              { value: "dataset", label: "From a dataset" },
            ]}
          />
        }
      >
        {source === "counts" ? (
          <div className="grid grid-cols-2 gap-4 @2xl:grid-cols-4">
            {([["visitors_a", "Visitors A"], ["conversions_a", "Conversions A"], ["visitors_b", "Visitors B"], ["conversions_b", "Conversions B"]] as const).map(([k, label]) => (
              <Field key={k} label={label} htmlFor={`ab-${k}`}>
                <TextInput id={`ab-${k}`} type="number" min={0} value={counts[k]} className="tabular-nums"
                           onChange={(e) => setCounts({ ...counts, [k]: Number(e.target.value) })} />
              </Field>
            ))}
          </div>
        ) : (
          <div className="grid gap-4 @2xl:grid-cols-2">
            <Field label="Dataset" htmlFor="ab-ds"><DatasetPicker id="ab-ds" slug={slug} value={datasetId} onChange={(v) => { setDatasetId(v); setVariant(""); setMetric(""); }} /></Field>
            <Field label="Outcome type" htmlFor="ab-kind">
              <NativeSelect id="ab-kind" value={kind} onChange={(e) => setKind(e.target.value as "conversion" | "mean")}>
                <option value="conversion">Converted or not (yes/no, 1/0)</option>
                <option value="mean">A number (revenue, time…)</option>
              </NativeSelect>
            </Field>
            <Field label="Variant column (two values)" htmlFor="ab-var"><ColumnPicker id="ab-var" columns={columns} value={variant} onChange={setVariant} /></Field>
            <Field label="Outcome column" htmlFor="ab-met"><ColumnPicker id="ab-met" columns={columns} value={metric} onChange={setMetric} exclude={variant} /></Field>
            {kind === "conversion" && (
              <Field label="Value that counts as a conversion (optional)" htmlFor="ab-succ" hint="Leave empty for yes/no, true/false or 1/0 columns">
                <TextInput id="ab-succ" value={success} onChange={(e) => setSuccess(e.target.value)} placeholder="e.g. purchased" />
              </Field>
            )}
          </div>
        )}
        <RunButton
          pending={run.isPending}
          disabled={run.isPending || (source === "dataset" && (!datasetId || !variant || !metric))}
          onClick={() => run.mutate()}
          label="Analyse"
          pendingLabel="Analysing…"
        />
        <ErrorNote error={run.error} />
      </Section>
      {run.data && <StatResult result={run.data} />}
    </>
  );
}

export function SampleSizeTest({ slug }: { slug: string }) {
  const [kind, setKind] = useState<"proportion" | "mean">("proportion");
  const [form, setForm] = useState({ baseline_rate: 0.1, minimum_effect: 10, std: 10, alpha: 0.05, power: 0.8, relative: true });
  const run = useMutation({
    mutationFn: () => apiClient.post<{ sentence: string; per_group: { A: number; B: number }; total: number }>(
      `/workspaces/${slug}/statistics/sample-size`,
      {
        body: kind === "proportion"
          ? { kind, baseline_rate: form.baseline_rate, minimum_effect: form.minimum_effect / 100, // % of the rate, or percentage points
              relative: form.relative, alpha: form.alpha, power: form.power }
          : { kind, std: form.std, minimum_effect: form.minimum_effect, alpha: form.alpha, power: form.power },
      }),
  });
  return (
    <>
      <Section title="Inputs" tour="stat-ss-inputs">
        <div className="grid gap-4 @2xl:grid-cols-3">
          <Field label="Outcome" htmlFor="ss-kind">
            <NativeSelect id="ss-kind" value={kind} onChange={(e) => setKind(e.target.value as "proportion" | "mean")}>
              <option value="proportion">A rate (conversion)</option>
              <option value="mean">An average (number)</option>
            </NativeSelect>
          </Field>
          {kind === "proportion" ? (
            <>
              <Field label="Current rate" htmlFor="ss-base" hint="0.10 = 10%">
                <TextInput id="ss-base" type="number" step="0.01" min={0.001} max={0.999} value={form.baseline_rate} className="tabular-nums"
                           onChange={(e) => setForm({ ...form, baseline_rate: Number(e.target.value) })} />
              </Field>
              <Field label={form.relative ? "Smallest lift to detect (% of the rate)" : "Smallest lift to detect (points)"} htmlFor="ss-mde">
                <div className="flex gap-2">
                  <TextInput id="ss-mde" type="number" step="0.5" value={form.minimum_effect} className="tabular-nums"
                             onChange={(e) => setForm({ ...form, minimum_effect: Number(e.target.value) })} />
                  <NativeSelect aria-label="Lift type" className="w-32 shrink-0" value={form.relative ? "rel" : "abs"}
                                onChange={(e) => setForm({ ...form, relative: e.target.value === "rel" })}>
                    <option value="rel">relative %</option>
                    <option value="abs">points</option>
                  </NativeSelect>
                </div>
              </Field>
            </>
          ) : (
            <>
              <Field label="Standard deviation of the metric" htmlFor="ss-std">
                <TextInput id="ss-std" type="number" min={0} value={form.std} className="tabular-nums" onChange={(e) => setForm({ ...form, std: Number(e.target.value) })} />
              </Field>
              <Field label="Smallest difference to detect" htmlFor="ss-mde2">
                <TextInput id="ss-mde2" type="number" value={form.minimum_effect} className="tabular-nums" onChange={(e) => setForm({ ...form, minimum_effect: Number(e.target.value) })} />
              </Field>
            </>
          )}
          <Field label="False-alarm rate (alpha)" htmlFor="ss-alpha">
            <TextInput id="ss-alpha" type="number" step="0.01" min={0.001} max={0.2} value={form.alpha} className="tabular-nums" onChange={(e) => setForm({ ...form, alpha: Number(e.target.value) })} />
          </Field>
          <Field label="Power" htmlFor="ss-power" hint="Chance of detecting the effect if it is real">
            <TextInput id="ss-power" type="number" step="0.05" min={0.5} max={0.99} value={form.power} className="tabular-nums" onChange={(e) => setForm({ ...form, power: Number(e.target.value) })} />
          </Field>
        </div>
        <RunButton pending={run.isPending} disabled={run.isPending} onClick={() => run.mutate()} label="Calculate" pendingLabel="Calculating…" />
        <ErrorNote error={run.error} />
      </Section>
      {run.data && (
        <Section title="Result" tour="stat-ss-result">
          <MetricStrip className="@2xl:grid-cols-2">
            <Metric label="Rows per variant" value={run.data.per_group.A.toLocaleString()} />
            <Metric label="Rows in total" value={run.data.total.toLocaleString()} />
          </MetricStrip>
          <p className="text-callout text-foreground">{run.data.sentence}</p>
        </Section>
      )}
    </>
  );
}

export function ModelsTest({ slug }: { slug: string }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const { data } = useQuery({
    queryKey: ["models", slug],
    queryFn: () => apiClient.get<{ data: ModelRow[] }>(`/workspaces/${slug}/models?limit=500`),
  });
  const models = (data?.data ?? []).filter((m) => m.status === "completed");
  const first = models.find((m) => m.id === a);
  const partners = first ? models.filter((m) => m.id !== a && m.training_dataset_id === first.training_dataset_id && m.target_column === first.target_column) : [];
  const run = useMutation({
    mutationFn: () => apiClient.post<StatResultData>(`/workspaces/${slug}/statistics/models`, { body: { model_a: a, model_b: b } }),
  });
  return (
    <>
      <Section
        tour="stat-models-inputs"
        title="Inputs"
        description="Pairs the two models' cross-validation fold scores and applies the corrected resampled t-test (Nadeau-Bengio), which allows for folds sharing training rows."
      >
        <div className="grid gap-4 @2xl:grid-cols-2">
          <Field tour="stat-models-a" label="Model A" htmlFor="mc-a">
            <NativeSelect id="mc-a" value={a} onChange={(e) => { setA(e.target.value); setB(""); }}>
              <option value="">Choose a model</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.name} v{m.version}</option>)}
            </NativeSelect>
          </Field>
          <Field tour="stat-models-b" label="Model B" htmlFor="mc-b" hint={a && !partners.length ? "No other model was trained on the same dataset and target." : "Same dataset and target as A"}>
            <NativeSelect id="mc-b" value={b} onChange={(e) => setB(e.target.value)} disabled={!partners.length}>
              <option value="">Choose a model</option>
              {partners.map((m) => <option key={m.id} value={m.id}>{m.name} v{m.version}</option>)}
            </NativeSelect>
          </Field>
        </div>
        <RunButton pending={run.isPending} disabled={!a || !b || run.isPending} onClick={() => run.mutate()} label="Compare" pendingLabel="Comparing…" />
        <ErrorNote error={run.error} />
      </Section>
      {run.data && <StatResult result={run.data} />}
    </>
  );
}

export const TEST_COMPONENTS: Record<string, (p: { slug: string }) => React.JSX.Element> = {
  compare: CompareTest,
  ab: ABTest,
  "sample-size": SampleSizeTest,
  models: ModelsTest,
};
