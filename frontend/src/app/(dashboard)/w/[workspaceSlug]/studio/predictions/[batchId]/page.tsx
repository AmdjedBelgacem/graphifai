"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useCallback, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RefreshCw, Download, BrainCircuit, Loader2, BarChart3, ArrowUpDown, Table2 } from "lucide-react";
import {
  BarChart as RechartsBarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";
import { SHAPWaterfallChart } from "@/components/dashboard/SHAPWaterfallChart";
import { StatusLabel } from "@/components/dashboard/StatusLabel";
import { AXIS, GRID, SERIES, TOOLTIP } from "@/components/dashboard/dataset-detail/DatasetCharts";
import { cn, formatDate } from "@/lib/utils";
import { toast } from "sonner";
import {
  MainPane,
  InspectorSection,
  Properties,
  Section,
  Group,
  Metric,
  MetricStrip,
  Notice,
  EmptyState,
  Table,
  Th,
  Td,
  Tag,
} from "@/components/workbench";

const STATUS_WORD: Record<string, string> = {
  completed: "Completed",
  failed: "Failed",
  running: "Scoring",
  pending: "Queued",
};

function isPositive(v: unknown) {
  return String(v).toLowerCase() === "approved" || v === 1;
}

function fmtDuration(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

function fmtInput(val: unknown) {
  return typeof val === "number"
    ? Math.abs(val) >= 1000
      ? val.toFixed(0)
      : Math.abs(val) >= 1
        ? val.toFixed(2)
        : val.toFixed(4)
    : String(val ?? "—");
}

export default function PredictionBatchDetailPage() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const batchId = params.batchId as string;
  const [selectedPredictionIdx, setSelectedPredictionIdx] = useState<number | null>(null);

  const { data: batch, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["batch", batchId],
    queryFn: () =>
      apiClient.get<any>(`/workspaces/${slug}/predictions/batches/${batchId}`),
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      if (s === "running" || s === "pending") return 3000;
      return false;
    },
  });

  const { data: model } = useQuery({
    queryKey: ["model", batch?.model_id],
    queryFn: () =>
      apiClient.get<any>(`/workspaces/${slug}/models/${batch.model_id}`),
    enabled: !!batch?.model_id,
  });

  const shapMutation = useMutation({
    // Explain the batch row itself (its inputs), not a training row.
    mutationFn: ({ sampleIndex }: { sampleIndex: number }) =>
      apiClient.post<any>(
        `/workspaces/${slug}/models/${batch.model_id}/shap/waterfall`,
        { body: { features: predictions[sampleIndex]?.input_data ?? {} } }
      ),
    onSuccess: () => toast.success("SHAP explanation generated"),
    onError: (err: any) => toast.error(err.message || "Failed to generate SHAP explanation"),
  });

  const predictions = useMemo(() => batch?.predictions ?? [], [batch?.predictions]);

  const avgConfidence = useMemo(() => {
    if (predictions.length === 0) return 0;
    return predictions.reduce((s: number, p: any) => s + (p.confidence ?? 0), 0) / predictions.length;
  }, [predictions]);

  const isClassification = model?.task === "classification";

  const distribution = useMemo(() => {
    if (predictions.length === 0) return [];

    if (isClassification) {
      const counts: Record<string, number> = predictions.reduce(
        (acc: Record<string, number>, p: any) => {
          const key = String(p.output_data?.prediction ?? "unknown");
          acc[key] = (acc[key] || 0) + 1;
          return acc;
        }, {}
      );
      return Object.entries(counts).map(([key, count]) => ({
        label: key,
        count: count as number,
      }));
    }

    // Regression: bucket into histogram bins
    const values = predictions
      .map((p: any) => Number(p.output_data?.prediction))
      .filter((v: number) => !isNaN(v));
    if (values.length === 0) return [];
    const min = Math.min(...values);
    const max = Math.max(...values);
    const binCount = Math.min(10, Math.ceil(Math.sqrt(values.length)));
    const range = max - min;
    if (range === 0) return [{ label: Number(min).toFixed(4), count: values.length }];
    const binWidth = range / binCount;
    const bins = Array.from({ length: binCount }, (_, i) => {
      const lo = min + i * binWidth;
      const hi = i === binCount - 1 ? max + 0.001 : min + (i + 1) * binWidth;
      return {
        label: `${lo.toFixed(2)}-${(i === binCount - 1 ? max : hi).toFixed(2)}`,
        count: values.filter((v: number) => v >= lo && v < hi).length,
      };
    });
    return bins;
  }, [predictions, isClassification]);

  /** Min / max / mean / median of numeric predictions (regression). */
  const numericSummary = useMemo(() => {
    const vals = predictions
      .map((p: any) => Number(p.output_data?.prediction))
      .filter((v: number) => !isNaN(v))
      .sort((a: number, b: number) => a - b);
    if (vals.length === 0) return null;
    const mid = Math.floor(vals.length / 2);
    return {
      min: vals[0],
      max: vals[vals.length - 1],
      mean: predictions.reduce((s: number, p: any) => s + Number(p.output_data?.prediction ?? 0), 0) / predictions.length,
      median: vals.length % 2 !== 0 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2,
    };
  }, [predictions]);

  const topFeatures = useMemo(() => {
    const fi = model?.feature_importance as Record<string, number> | undefined;
    if (!fi) return [];
    return Object.entries(fi)
      .sort(([, a], [, b]) => (b as number) - (a as number))
      .slice(0, 10)
      .map(([name, value]) => ({ name: name.replace(/_/g, " "), value: value as number }));
  }, [model?.feature_importance]);

  const exportCSV = useCallback(() => {
    if (predictions.length === 0) return;
    const keys = [
      ...new Set(predictions.flatMap((p: any) => Object.keys(p.input_data ?? {}))),
    ] as string[];
    const header = ["prediction", "confidence", ...keys].join(",");
    const rows = predictions.map((p: any) =>
      [
        p.output_data?.prediction ?? "",
        p.confidence ?? "",
        ...keys.map((k) => (p.input_data as Record<string, unknown>)?.[k] ?? ""),
      ].join(",")
    );
    const csv = [header, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `batch-${batchId}-predictions.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [predictions, batchId]);

  if (isLoading) {
    return (
      <div className="flex h-full flex-1 flex-col gap-4 bg-card p-7">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-5 w-96" />
        <Skeleton className="mt-6 h-[50dvh] w-full rounded-[12px]" />
      </div>
    );
  }

  const base = `/w/${slug}/studio`;

  if (!batch) {
    return (
      <div className="flex h-full flex-1 items-center justify-center bg-card">
        <EmptyState
          icon={Table2}
          title="Batch not found"
          description="It may have been removed, or it belongs to another workspace."
          action={
            <Button asChild size="sm" variant="secondary">
              <Link href={`${base}/predictions`}>All predictions</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const status: string = batch.status;
  const inputColumns: string[] = predictions.length > 0 ? Object.keys(predictions[0].input_data ?? {}) : [];
  const duration =
    status === "completed" && batch.created_at && batch.updated_at
      ? new Date(batch.updated_at).getTime() - new Date(batch.created_at).getTime()
      : null;
  const fiCount = model?.feature_importance ? Object.keys(model.feature_importance as Record<string, number>).length : 0;
  const top = distribution.length > 0 ? distribution.reduce((a: any, b: any) => (a.count > b.count ? a : b)) : null;
  const selected = selectedPredictionIdx !== null ? predictions[selectedPredictionIdx] : null;

  const inspector = (
    <>
      <InspectorSection title="Batch" tour="batch-facts">
        <Properties
          items={[
            { label: "Status", value: <StatusLabel status={status} label={STATUS_WORD[status] ?? undefined} /> },
            { label: "Rows", value: <span className="tabular-nums">{(batch.row_count ?? predictions.length).toLocaleString()}</span> },
            { label: "Created", value: formatDate(batch.created_at) },
            { label: "Duration", value: duration != null && duration >= 0 ? fmtDuration(duration) : "—" },
          ]}
        />
      </InspectorSection>
      <InspectorSection title="Model" tour="batch-model-facts">
        {model ? (
          <Properties
            items={[
              {
                label: "Name",
                value: (
                  <Link href={`${base}/models/${model.id}`} className="text-link hover:underline">
                    {model.name}
                  </Link>
                ),
              },
              { label: "Version", value: model.version != null ? `v${model.version}` : "—" },
              { label: "Algorithm", value: model.algorithm ?? "—" },
              { label: "Task", value: model.task ? String(model.task).charAt(0).toUpperCase() + String(model.task).slice(1) : "—" },
            ]}
          />
        ) : (
          <p className="text-subhead text-muted-foreground">Loading…</p>
        )}
      </InspectorSection>
    </>
  );

  return (
    <Tabs defaultValue="results" className="flex h-full min-h-0 min-w-0 flex-1">
      <MainPane
        title={batch.name || "Batch prediction"}
        meta={
          <>
            <StatusLabel status={status} label={STATUS_WORD[status] ?? undefined} />
            <span className="tabular-nums">{predictions.length.toLocaleString()} predictions</span>
            {model && <span>{model.name} v{model.version}</span>}
          </>
        }
        back={{ href: `${base}/predictions`, label: "Predictions" }}
        actions={
          <>
            <Button size="sm" variant="ghost" data-tour="batch-refresh" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
              Refresh
            </Button>
            <Button size="sm" variant="primary" data-tour="batch-export" onClick={exportCSV} disabled={predictions.length === 0}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </>
        }
        tabs={
          <TabsList>
            <TabsTrigger value="results">Results</TabsTrigger>
            <TabsTrigger value="distribution"><BarChart3 className="h-3.5 w-3.5" />Distribution</TabsTrigger>
            {model?.feature_importance && (
              <TabsTrigger value="features"><ArrowUpDown className="h-3.5 w-3.5" />Feature importance</TabsTrigger>
            )}
            {model?.model_s3_key && (
              <TabsTrigger value="shap"><BrainCircuit className="h-3.5 w-3.5" />Explain</TabsTrigger>
            )}
          </TabsList>
        }
        inspector={inspector}
      >
        {status === "failed" && (
          <Notice tone="destructive" title="This batch failed" tour="batch-failed">
            {batch.error_message || "Scoring stopped before any results were saved."}
          </Notice>
        )}
        {(status === "running" || status === "pending") && (
          <Notice tone="info" icon={Loader2} title={status === "pending" ? "Queued" : "Scoring rows…"} tour="batch-scoring">
            This page refreshes on its own until the batch is done.
          </Notice>
        )}

        <TabsContent value="results" className="space-y-8">
          <MetricStrip tour="batch-metrics">
            <Metric label="Predictions" value={predictions.length.toLocaleString()} />
            <Metric label="Avg. confidence" value={avgConfidence > 0 ? (avgConfidence * 100).toFixed(1) + "%" : "—"} />
            {isClassification ? (
              <>
                <Metric label="Classes" value={distribution.length || "—"} />
                <Metric label="Most predicted" value={top ? top.label : "—"} detail={top ? `${top.count.toLocaleString()} rows` : undefined} />
              </>
            ) : model ? (
              <>
                <Metric label="Mean" value={numericSummary ? numericSummary.mean.toFixed(2) : "—"} />
                <Metric label="Median" value={numericSummary ? numericSummary.median.toFixed(2) : "—"} />
              </>
            ) : (
              <>
                <Metric label="Mean" value="—" />
                <Metric label="Median" value="—" />
              </>
            )}
          </MetricStrip>

          <Section title="Rows" description="Each input row with what the model predicted." tour="batch-rows">
            <Group>
              {predictions.length > 0 ? (
                <Table>
                  <thead>
                    <tr>
                      {inputColumns.map((key: string) => (
                        <Th key={key}>{key.replace(/_/g, " ")}</Th>
                      ))}
                      <Th>Prediction</Th>
                      <Th align="right">Confidence</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {predictions.map((p: any, idx: number) => (
                      <tr key={p.id || idx} className="transition-colors hover:bg-fill">
                        {Object.values(p.input_data ?? {}).map((val: any, vi: number) => (
                          <Td key={vi} className="whitespace-nowrap">{String(val)}</Td>
                        ))}
                        <Td>
                          <Tag tone={isPositive(p.output_data?.prediction) ? "success" : "neutral"}>
                            {String(p.output_data?.prediction)}
                          </Tag>
                        </Td>
                        <Td align="right">
                          {p.confidence != null ? (p.confidence * 100).toFixed(1) + "%" : "—"}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              ) : (
                <EmptyState icon={Table2} title="No predictions yet" description="Rows appear here once the batch has been scored." />
              )}
            </Group>
          </Section>
        </TabsContent>

        <TabsContent value="distribution" className="space-y-8">
          <Section
            tour="batch-distribution"
            title={isClassification ? "Prediction distribution" : "Prediction histogram"}
            description={
              isClassification
                ? "Count of each predicted class across the batch"
                : `Range of predicted values across ${predictions.length} predictions`
            }
          >
            {distribution.length > 0 ? (
              <Group padded>
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <RechartsBarChart data={distribution} margin={{ top: 4, right: 8, bottom: 20, left: 0 }}>
                      <CartesianGrid stroke={GRID} strokeOpacity={0.4} vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={AXIS}
                        tickLine={false}
                        angle={isClassification ? 0 : -15}
                        textAnchor={isClassification ? "middle" : "end"}
                        height={40}
                      />
                      <YAxis tick={AXIS} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
                      <Tooltip
                        {...TOOLTIP}
                        cursor={{ fill: "var(--fill)" }}
                        formatter={(_: any, __: any, props: any) => {
                          const item = props.payload;
                          const pct = ((item.count as number) / predictions.length) * 100;
                          return [`${item.count} (${pct.toFixed(1)}%)`, "Count"];
                        }}
                      />
                      <Bar dataKey="count" fill={SERIES} radius={[3, 3, 0, 0]} maxBarSize={48} isAnimationActive={false} />
                    </RechartsBarChart>
                  </ResponsiveContainer>
                </div>
              </Group>
            ) : (
              <Group>
                <EmptyState icon={BarChart3} title="No data to display" />
              </Group>
            )}
          </Section>

          {distribution.length > 0 && (
            <Section title="Summary" tour="batch-summary">
              <MetricStrip>
                {isClassification ? (
                  <>
                    <Metric label="Classes" value={distribution.length} />
                    <Metric label="Highest class" value={top?.label ?? "—"} />
                    <Metric label="Max count" value={top?.count ?? "—"} />
                    <Metric label="Avg. confidence" value={avgConfidence > 0 ? (avgConfidence * 100).toFixed(1) + "%" : "—"} />
                  </>
                ) : (
                  <>
                    <Metric label="Min" value={numericSummary ? numericSummary.min.toFixed(2) : "—"} />
                    <Metric label="Max" value={numericSummary ? numericSummary.max.toFixed(2) : "—"} />
                    <Metric label="Mean" value={numericSummary ? numericSummary.mean.toFixed(2) : "—"} />
                    <Metric label="Median" value={numericSummary ? numericSummary.median.toFixed(2) : "—"} />
                  </>
                )}
              </MetricStrip>
            </Section>
          )}
        </TabsContent>

        <TabsContent value="features" className="space-y-8">
          <Section
            tour="batch-features"
            title="Feature importance"
            description="Relative importance of each feature in the model's predictions"
            actions={fiCount > 0 && <Tag>Top {Math.min(fiCount, 10)} of {fiCount}</Tag>}
          >
            {topFeatures.length > 0 ? (
              <Group padded>
                <div style={{ height: Math.max(160, topFeatures.length * 30 + 30) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <RechartsBarChart data={topFeatures} layout="vertical" margin={{ top: 4, right: 8, bottom: 4, left: 8 }}>
                      <CartesianGrid stroke={GRID} strokeOpacity={0.4} horizontal={false} />
                      <XAxis type="number" tick={AXIS} tickLine={false} domain={[0, "auto"]} />
                      <YAxis
                        dataKey="name"
                        type="category"
                        tick={{ ...AXIS, fill: "hsl(var(--foreground))" }}
                        tickLine={false}
                        axisLine={false}
                        width={130}
                      />
                      <Tooltip
                        {...TOOLTIP}
                        formatter={(value: any) => [Number(value).toFixed(4), "Importance"]}
                        cursor={{ fill: "var(--fill)" }}
                      />
                      <Bar dataKey="value" fill={SERIES} radius={[0, 3, 3, 0]} maxBarSize={18} isAnimationActive={false} />
                    </RechartsBarChart>
                  </ResponsiveContainer>
                </div>
              </Group>
            ) : (
              <Group>
                <EmptyState icon={ArrowUpDown} title="Not available" description="Feature importance is not available for this model." />
              </Group>
            )}
          </Section>
        </TabsContent>

        <TabsContent value="shap" className="space-y-8">
          <Section
            tour="batch-explain"
            title="Explain a prediction"
            description="Pick a row to see how each feature pushed its prediction up or down (first 20 rows)."
            actions={selectedPredictionIdx !== null && <Tag tone="primary">Row {selectedPredictionIdx + 1}</Tag>}
          >
            {predictions.length > 0 ? (
              <div className="flex gap-2 overflow-x-auto pb-1" data-tour="batch-explain-rows">
                {predictions.slice(0, 20).map((p: any, idx: number) => {
                  const isSel = selectedPredictionIdx === idx;
                  return (
                    <button
                      key={p.id || idx}
                      type="button"
                      onClick={() => {
                        setSelectedPredictionIdx(idx);
                        shapMutation.mutate({ sampleIndex: idx });
                      }}
                      disabled={shapMutation.isPending}
                      aria-pressed={isSel}
                      className={cn(
                        "flex min-w-[64px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-[9px] px-3 py-2 transition-colors",
                        isSel ? "bg-primary text-primary-foreground" : "bg-fill text-foreground hover:bg-fill-strong",
                        shapMutation.isPending && "cursor-not-allowed opacity-60"
                      )}
                    >
                      <span className="text-subhead font-semibold tabular-nums">#{idx + 1}</span>
                      <span className={cn("font-mono text-[11px] tabular-nums", isSel ? "text-primary-foreground/80" : "text-muted-foreground")}>
                        {p.output_data?.prediction != null ? String(p.output_data.prediction).slice(0, 6) : "—"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <Group>
                <EmptyState icon={BrainCircuit} title="Nothing to explain yet" description="No predictions available for SHAP explanation." />
              </Group>
            )}
          </Section>

          {predictions.length > 0 && (
            <>
              {shapMutation.isPending && (
                <Group className="flex h-64 items-center justify-center">
                  <p className="flex items-center gap-2 text-subhead text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating SHAP explanation…
                  </p>
                </Group>
              )}

              {shapMutation.isError && (
                <Notice
                  tone="destructive"
                  title="Failed to generate SHAP explanation"
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (selectedPredictionIdx !== null) {
                          shapMutation.mutate({ sampleIndex: selectedPredictionIdx });
                        }
                      }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry
                    </Button>
                  }
                />
              )}

              {shapMutation.data && (
                <div className="grid gap-8 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                  <Section title="Contributions" tour="batch-contributions">
                    <SHAPWaterfallChart
                      base_value={shapMutation.data.base_value}
                      contributions={shapMutation.data.contributions}
                      prediction={shapMutation.data.prediction}
                    />
                  </Section>

                  {selected && (
                    <Section title="Input values" tour="batch-input-values">
                      <Group rows>
                        <div className="flex items-center justify-between gap-3 px-4 py-2 text-callout">
                          <span className="text-muted-foreground">Prediction</span>
                          <Tag tone={isPositive(selected.output_data?.prediction) ? "success" : "neutral"}>
                            {String(selected.output_data?.prediction)}
                          </Tag>
                        </div>
                        <div className="flex items-center justify-between gap-3 px-4 py-2 text-callout">
                          <span className="text-muted-foreground">Confidence</span>
                          <span className="tabular-nums">
                            {selected.confidence != null ? (selected.confidence * 100).toFixed(1) + "%" : "—"}
                          </span>
                        </div>
                        {Object.entries(selected.input_data ?? {}).map(([key, val]) => (
                          <div key={key} className="flex items-center justify-between gap-3 px-4 py-2 text-callout">
                            <span className="min-w-0 truncate text-foreground">{key.replace(/_/g, " ")}</span>
                            <span className="ml-2 max-w-[45%] truncate text-right tabular-nums text-muted-foreground">{fmtInput(val)}</span>
                          </div>
                        ))}
                      </Group>
                    </Section>
                  )}
                </div>
              )}

              {!shapMutation.isPending && !shapMutation.data && !shapMutation.isError && (
                <Group>
                  <EmptyState icon={BrainCircuit} title="Pick a row above" description="The explanation is computed for that row's own inputs." />
                </Group>
              )}
            </>
          )}
        </TabsContent>
      </MainPane>
    </Tabs>
  );
}
