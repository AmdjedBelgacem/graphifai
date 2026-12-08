"use client";

import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Copy, HelpCircle, Loader2, Radio, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import {
  Section, Group, Metric, MetricStrip, Notice, EmptyState, Field, NativeSelect, Table, Th, Td, Tag, CodeBlock,
} from "@/components/workbench";
import { AXIS, GRID, REFERENCE, SERIES, TOOLTIP, formatMetric, metricLabel } from "./EvaluationSection";

/* ── Types (snake_case, as the API sends them) ──────────────────────── */

interface Bin { bin: string; reference: number | null; current: number | null }
interface ColumnDrift {
  column?: string;
  type: "numeric" | "categorical";
  level: "stable" | "moderate" | "major" | "unknown";
  psi: number | null;
  test?: string;
  p_value: number | null;
  reference?: { mean: number | null; median: number | null };
  current?: { mean: number | null; median: number | null };
  bins?: Bin[];
  missing?: { reference: number | null; current: number | null };
  unseen_values?: string[];
  key_feature?: boolean;
  importance?: number | null;
  note?: string;
}
interface DriftReport {
  status: "ok" | "warning" | "alert" | "insufficient";
  summary: string;
  method: string;
  reference_rows: number;
  current_rows: number;
  features: ColumnDrift[];
  prediction: ColumnDrift | null;
  window_days?: number | null;
  created_at?: string;
}
interface PerformanceReport {
  status: "ok" | "alert" | "insufficient";
  summary: string;
  method: string;
  rows: number;
  primary_metric: string;
  metrics: { metric: string; training: number | null; current: number | null; change: number | null; higher_is_better: boolean | null }[];
  created_at?: string;
}
interface SavedReport<T> { id: string; kind: string; status: string; created_at: string; report: T }
interface Overview {
  traffic: { date: string; predictions: number; single: number; batch: number }[];
  total_predictions: number;
  days: number;
  latest_drift: SavedReport<DriftReport> | null;
  latest_performance: SavedReport<PerformanceReport> | null;
  deployed_version: number | null;
  versions: { id: string; version: number; status: string; is_deployed: boolean; metrics: Record<string, number>; created_at: string }[];
}
interface Schema {
  inputs: { name: string; kind: string; min?: number | null; max?: number | null; median?: number | null; values?: (string | boolean)[]; more_values?: boolean }[];
  curl: string;
  requests: { realtime: { body: unknown }; serve: { path: string; body: unknown } };
  environment_warnings: { package: string; trained_with: string; running: string }[];
}

/* ── Small pieces ───────────────────────────────────────────────────── */

const STATUS = {
  ok: { label: "OK", icon: CheckCircle2, cls: "text-success" },
  stable: { label: "Stable", icon: CheckCircle2, cls: "text-success" },
  warning: { label: "Warning", icon: AlertTriangle, cls: "text-warning" },
  moderate: { label: "Moderate", icon: AlertTriangle, cls: "text-warning" },
  alert: { label: "Alert", icon: XCircle, cls: "text-destructive" },
  major: { label: "Major", icon: XCircle, cls: "text-destructive" },
  insufficient: { label: "Too few rows", icon: HelpCircle, cls: "text-muted-foreground" },
  unknown: { label: "Unknown", icon: HelpCircle, cls: "text-muted-foreground" },
} as const;

/** A report status: icon plus a word. */
function ReportStatus({ status }: { status: keyof typeof STATUS | string }) {
  const s = STATUS[status as keyof typeof STATUS] ?? STATUS.unknown;
  const Icon = s.icon;
  return (
    <span className="inline-flex items-center gap-1 font-medium">
      <Icon className={cn("h-3.5 w-3.5", s.cls)} aria-hidden />
      <span className="text-foreground">{s.label}</span>
    </span>
  );
}

const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
const num = (v: number | null | undefined) => (v == null ? "—" : formatMetric("x", v));
const pValue = (p: number | null | undefined) => (p == null ? "—" : p < 0.001 ? "< 0.001" : p.toFixed(3));

function BinsChart({ bins }: { bins: Bin[] }) {
  const data = bins.map((b) => ({ bin: b.bin, Training: (b.reference ?? 0) * 100, New: (b.current ?? 0) * 100 }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }} barGap={2}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="bin" tick={AXIS} interval={0} angle={-20} textAnchor="end" height={48} />
        <YAxis tick={AXIS} unit="%" />
        <Tooltip {...TOOLTIP} formatter={(v: number) => `${v.toFixed(1)}%`} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="Training" fill={REFERENCE} radius={[4, 4, 0, 0]} />
        <Bar dataKey="New" fill={SERIES} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function shift(c: ColumnDrift): string {
  if (c.type === "numeric") return `mean ${num(c.reference?.mean)} → ${num(c.current?.mean)}`;
  const moved = [...(c.bins ?? [])]
    .sort((a, b) => Math.abs((b.current ?? 0) - (b.reference ?? 0)) - Math.abs((a.current ?? 0) - (a.reference ?? 0)))[0];
  if (!moved) return "—";
  return `'${moved.bin}' ${pct(moved.reference)} → ${pct(moved.current)}`;
}

/* ── Drift ──────────────────────────────────────────────────────────── */

function DriftResult({ report }: { report: DriftReport }) {
  const [open, setOpen] = useState<string | null>(report.features.find((f) => f.level !== "stable")?.column ?? null);
  return (
    <div className="space-y-3" data-tour="monitoring-drift-result">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-callout">
        <ReportStatus status={report.status} />
        <span className="text-muted-foreground">{report.summary}</span>
      </div>
      <p className="text-subhead text-muted-foreground">
        {report.current_rows.toLocaleString()} new rows vs {report.reference_rows.toLocaleString()} training rows. {report.method}
      </p>
      {report.prediction && (
        <Group padded tour="monitoring-drift-output" className="flex flex-wrap items-center gap-x-6 gap-y-1 text-callout">
          <span className="font-medium">Model output</span>
          <ReportStatus status={report.prediction.level} />
          <span className="tabular-nums">PSI {num(report.prediction.psi)}</span>
          <span className="tabular-nums">p {pValue(report.prediction.p_value)}</span>
          <span className="text-muted-foreground">{shift(report.prediction)}</span>
        </Group>
      )}
      {report.features.length > 0 && (
        <Group tour="monitoring-drift-table">
          <Table>
            <thead>
              <tr>
                <Th>Column</Th>
                <Th>Drift</Th>
                <Th align="right">PSI</Th>
                <Th align="right">p-value</Th>
                <Th>Biggest change</Th>
                <Th align="right">Missing</Th>
              </tr>
            </thead>
            <tbody>
              {report.features.map((f) => {
                const isOpen = open === f.column;
                return (
                  <Fragment key={f.column}>
                    <tr
                      className="cursor-pointer transition-colors hover:bg-fill"
                      onClick={() => setOpen(isOpen ? null : f.column!)}
                      aria-expanded={isOpen}
                    >
                      <Td className="font-medium">
                        <span className="inline-flex items-center gap-1">
                          {f.bins ? (isOpen ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />) : null}
                          {f.column}
                        </span>
                        {f.key_feature && <Tag className="ml-1.5">key input</Tag>}
                      </Td>
                      <Td><ReportStatus status={f.level} /></Td>
                      <Td align="right">{num(f.psi)}</Td>
                      <Td align="right">{pValue(f.p_value)}</Td>
                      <Td className="text-muted-foreground">{f.note ?? shift(f)}</Td>
                      <Td align="right" className="whitespace-nowrap">{pct(f.missing?.reference)} → {pct(f.missing?.current)}</Td>
                    </tr>
                    {isOpen && f.bins && (
                      <tr>
                        <td colSpan={6} className="px-3 py-3 shadow-[inset_0_-0.5px_0_var(--separator)]">
                          <BinsChart bins={f.bins} />
                          {f.unseen_values && f.unseen_values.length > 0 && (
                            <p className="text-subhead text-muted-foreground">Values never seen in training: {f.unseen_values.join(", ")}</p>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
        </Group>
      )}
    </div>
  );
}

/* ── Main ───────────────────────────────────────────────────────────── */

/** The Monitoring tab: traffic, drift, performance on labelled rows, versions + rollback, request format. */
export function MonitoringSection({ slug, modelId }: { slug: string; modelId: string }) {
  const qc = useQueryClient();
  const { canDeploy } = usePermissions();
  const base = `/workspaces/${slug}/models/${modelId}`;
  const [days, setDays] = useState(7);
  const [driftDataset, setDriftDataset] = useState("");
  const [perfDataset, setPerfDataset] = useState("");
  const [drift, setDrift] = useState<DriftReport | null>(null);
  const [perf, setPerf] = useState<PerformanceReport | null>(null);

  const { data: overview } = useQuery({
    queryKey: ["monitoring", slug, modelId],
    queryFn: () => apiClient.get<Overview>(`${base}/monitoring?days=30`),
  });
  const { data: datasets } = useQuery({
    queryKey: ["datasets", slug, "for-monitoring"],
    queryFn: () => apiClient.get<{ data: { id: string; name: string }[] }>(`/workspaces/${slug}/datasets?limit=100`),
  });
  const { data: schema, error: schemaError, isLoading: schemaLoading } = useQuery({
    queryKey: ["schema", slug, modelId],
    queryFn: () => apiClient.get<Schema>(`${base}/schema`),
    retry: false,
  });

  const runDrift = useMutation({
    mutationFn: () => apiClient.post<DriftReport>(`${base}/monitoring/drift`, {
      body: driftDataset ? { dataset_id: driftDataset } : { days },
    }),
    onSuccess: (r) => { setDrift(r); qc.invalidateQueries({ queryKey: ["monitoring", slug, modelId] }); },
    onError: (e: any) => toast.error(e.message || "The drift check failed"),
  });
  const runPerf = useMutation({
    mutationFn: () => apiClient.post<PerformanceReport>(`${base}/monitoring/performance`, { body: { dataset_id: perfDataset } }),
    onSuccess: (r) => { setPerf(r); qc.invalidateQueries({ queryKey: ["monitoring", slug, modelId] }); },
    onError: (e: any) => toast.error(e.message || "The performance check failed"),
  });
  const rollback = useMutation({
    mutationFn: () => apiClient.post<{ message: string }>(`${base}/rollback`),
    onSuccess: (r) => {
      toast.success(r.message);
      qc.invalidateQueries({ queryKey: ["monitoring", slug, modelId] });
      qc.invalidateQueries({ queryKey: ["model", modelId] });
    },
    onError: (e: any) => toast.error(e.message || "Rollback failed"),
  });

  const driftShown = drift ?? overview?.latest_drift?.report ?? null;
  const perfShown = perf ?? overview?.latest_performance?.report ?? null;
  const datasetOptions = datasets?.data ?? [];

  return (
    <>
      <MetricStrip tour="monitoring-metrics">
        <Metric
          label="Predictions, 30 days"
          value={(overview?.total_predictions ?? 0).toLocaleString()}
          detail="realtime, API and batch rows"
        />
        <Metric
          label="Input drift"
          value={overview?.latest_drift ? <span className="text-callout"><ReportStatus status={overview.latest_drift.status} /></span> : "—"}
          detail={overview?.latest_drift ? `checked ${new Date(overview.latest_drift.created_at).toLocaleDateString()}` : "not checked yet"}
        />
        <Metric
          label="Performance"
          value={overview?.latest_performance ? <span className="text-callout"><ReportStatus status={overview.latest_performance.status} /></span> : "—"}
          detail={overview?.latest_performance ? `checked ${new Date(overview.latest_performance.created_at).toLocaleDateString()}` : "needs labelled rows"}
        />
        <Metric label="Deployed version" value={overview?.deployed_version ? `v${overview.deployed_version}` : "none"} />
      </MetricStrip>

      <Section tour="monitoring-traffic" title="Predictions per day" description="Every logged prediction of this version over the last 30 days.">
        <Group padded>
          {overview && overview.traffic.length > 0 ? (
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={overview.traffic} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="date" tick={AXIS} />
                <YAxis tick={AXIS} allowDecimals={false} />
                <Tooltip
                  {...TOOLTIP}
                  formatter={(v: number, _n, item: any) => [`${v} (${item.payload.single} single, ${item.payload.batch} batch)`, "Predictions"]}
                />
                <Bar dataKey="predictions" fill={SERIES} radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState className="py-8" title="No predictions logged yet" />
          )}
        </Group>
      </Section>

      <Section
        tour="monitoring-drift"
        title="Input drift"
        description="Have the inputs moved away from the training data? A big shift in a key input makes the scores unreliable even before labels arrive."
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Logged predictions from the last" className="w-44" tour="monitoring-drift-days">
            <NativeSelect value={days} onChange={(e) => { setDays(Number(e.target.value)); setDriftDataset(""); }} disabled={!!driftDataset}>
              {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d} day{d > 1 ? "s" : ""}</option>)}
            </NativeSelect>
          </Field>
          <Field label="…or a dataset" className="w-56" tour="monitoring-drift-dataset">
            <NativeSelect value={driftDataset} onChange={(e) => setDriftDataset(e.target.value)}>
              <option value="">—</option>
              {datasetOptions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </NativeSelect>
          </Field>
          <Button size="sm" variant="primary" className="mb-1" data-tour="monitoring-drift-run" onClick={() => runDrift.mutate()} disabled={runDrift.isPending}>
            {runDrift.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Check drift
          </Button>
        </div>
        {driftShown && <DriftResult report={driftShown} />}
      </Section>

      <Section
        tour="monitoring-performance"
        title="Performance on new labelled rows"
        description="Upload rows whose outcome is now known (with the target column) to see whether the model still scores as it did at training."
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Labelled dataset" className="w-56" tour="monitoring-perf-dataset">
            <NativeSelect value={perfDataset} onChange={(e) => setPerfDataset(e.target.value)}>
              <option value="">Choose a dataset</option>
              {datasetOptions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </NativeSelect>
          </Field>
          <Button size="sm" variant="primary" className="mb-1" data-tour="monitoring-perf-run" onClick={() => runPerf.mutate()} disabled={!perfDataset || runPerf.isPending}>
            {runPerf.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Score
          </Button>
        </div>
        {perfShown && (
          <div className="space-y-3" data-tour="monitoring-perf-result">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-callout">
              <ReportStatus status={perfShown.status} />
              <span className="text-muted-foreground">{perfShown.summary}</span>
            </div>
            <Group>
              <Table>
                <thead>
                  <tr>
                    <Th>Metric</Th>
                    <Th align="right">At training</Th>
                    <Th align="right">New rows</Th>
                    <Th align="right">Change</Th>
                  </tr>
                </thead>
                <tbody>
                  {perfShown.metrics.map((m) => {
                    const strong = m.metric === perfShown.primary_metric && "font-semibold";
                    return (
                      <tr key={m.metric}>
                        <Td className={cn(strong)}>{metricLabel(m.metric)}</Td>
                        <Td align="right" className={cn(strong)}>{formatMetric(m.metric, m.training)}</Td>
                        <Td align="right" className={cn(strong)}>{formatMetric(m.metric, m.current)}</Td>
                        <Td align="right" className={cn(strong)}>
                          {m.change == null ? "—" : `${m.change > 0 ? "+" : ""}${formatMetric(m.metric, m.change)}`}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </Group>
            <p className="text-subhead text-muted-foreground">{perfShown.method}</p>
          </div>
        )}
      </Section>

      <Section
        tour="monitoring-versions"
        title="Serving version"
        description="Only one version of a model serves predictions at a time."
        actions={canDeploy && (overview?.versions?.length ?? 0) > 1 && overview?.deployed_version != null && (
          <Button variant="secondary" size="sm" data-tour="monitoring-rollback" onClick={() => rollback.mutate()} disabled={rollback.isPending}>
            {rollback.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
            Roll back to the previous version
          </Button>
        )}
      >
        <Group rows>
          {(overview?.versions ?? []).map((v) => (
            <div key={v.id} className="flex items-center gap-3 px-4 py-2.5 text-callout">
              <span className="w-12 font-medium tabular-nums">v{v.version}</span>
              <span className="flex-1 capitalize text-muted-foreground">{v.status}</span>
              <span className="tabular-nums text-muted-foreground">
                {v.metrics.f1_macro != null ? `F1 ${formatMetric("f1_macro", v.metrics.f1_macro)}`
                  : v.metrics.r2 != null ? `R² ${formatMetric("r2", v.metrics.r2)}` : ""}
              </span>
              <span className="w-24 text-right">
                {v.is_deployed && (
                  <span className="inline-flex items-center gap-1 text-subhead font-medium text-success">
                    <Radio className="h-3.5 w-3.5" aria-hidden />Deployed
                  </span>
                )}
              </span>
            </div>
          ))}
          {(overview?.versions ?? []).length === 0 && <p className="px-4 py-3 text-subhead text-muted-foreground">No versions yet.</p>}
        </Group>
      </Section>

      <Section tour="monitoring-request" title="Request format" description="What a prediction needs, with a ready-to-run example.">
        {schema ? (
          <>
            <Group>
              <Table>
                <thead>
                  <tr>
                    <Th>Input</Th>
                    <Th>Kind</Th>
                    <Th>In training</Th>
                  </tr>
                </thead>
                <tbody>
                  {schema.inputs.map((f) => (
                    <tr key={f.name}>
                      <Td className="font-mono">{f.name}</Td>
                      <Td className="text-muted-foreground">{f.kind}</Td>
                      <Td className="text-muted-foreground">
                        {f.kind === "number" && f.min != null && `${num(f.min)} to ${num(f.max)}`}
                        {f.values && f.kind !== "boolean" && `${f.values.slice(0, 5).join(", ")}${(f.values.length > 5 || f.more_values) ? ", …" : ""}`}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Group>
            <div className="relative">
              <CodeBlock code={schema.curl} />
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute right-2 top-2 text-muted-foreground"
                aria-label="Copy the example request"
                onClick={() => { navigator.clipboard.writeText(schema.curl); toast.success("Copied"); }}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
            {schema.environment_warnings.length > 0 && (
              <Notice tone="warning" title="Trained with different library versions">
                {schema.environment_warnings.map((w) => `${w.package} ${w.trained_with} → ${w.running}`).join(", ")}
              </Notice>
            )}
          </>
        ) : (
          <p className="text-subhead text-muted-foreground">
            {schemaLoading
              ? "Loading…"
              : schemaError
                ? `The model file could not be read: ${(schemaError as Error).message || "server error"}.`
                : "Available once training has finished."}
          </p>
        )}
      </Section>
    </>
  );
}
