"use client";

import { useParams, useRouter } from "next/navigation";
import { useMemo, useCallback, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  RefreshCw,
  Download,
  ChevronRight,
  Activity,
  CheckCircle2,
  Clock,
  BrainCircuit,
  AlertTriangle,
  Loader2,
  BarChart3,
  ArrowUpDown,
  Maximize2,
  Info,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  BarChart as RechartsBarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { BatchStatCard } from "@/components/dashboard/BatchStatCard";
import { SHAPWaterfallChart } from "@/components/dashboard/SHAPWaterfallChart";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export default function PredictionBatchDetailPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const batchId = params.batchId as string;
  const [selectedPredictionIdx, setSelectedPredictionIdx] = useState<number | null>(null);

  const { data: batch, isLoading } = useQuery({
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

  const stats = useMemo(() => {
    if (predictions.length === 0)
      return { avgConfidence: 0, approved: 0, rejected: 0 };
    const avgConfidence =
      predictions.reduce((s: number, p: any) => s + (p.confidence ?? 0), 0) / predictions.length;
    const approved = predictions.filter(
      (p: any) =>
        String(p.output_data?.prediction ?? "").toLowerCase() === "approved" ||
        p.output_data?.prediction === 1 ||
        p.output_data?.prediction === true
    ).length;
    return {
      avgConfidence,
      approved,
      rejected: predictions.length - approved,
    };
  }, [predictions]);

  const throughput = useMemo(() => {
    if (!batch || !batch.created_at || predictions.length === 0) return null;
    const created = new Date(batch.created_at).getTime();
    const now = Date.now();
    const hours = (now - created) / (1000 * 60 * 60);
    if (hours < 0.01) return null;
    const perHour = predictions.length / hours;
    if (perHour >= 1000) return (perHour / 1000).toFixed(1) + "k";
    return Math.round(perHour).toLocaleString();
  }, [batch, predictions]);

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

  const statusLabel = useMemo(() => {
    const s = batch?.status;
    if (s === "completed") return "Completed";
    if (s === "failed") return "Failed";
    if (s === "running") return "Running";
    if (s === "pending") return "Pending";
    return "—";
  }, [batch?.status]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-4 w-48 rounded-lg bg-muted animate-pulse" />
        <div className="h-8 w-72 rounded-lg bg-muted animate-pulse" />
        <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-36 rounded-xl border bg-card animate-pulse" />
          ))}
        </div>
        <div className="h-96 rounded-xl border bg-card animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <button
          onClick={() => router.push(`/w/${slug}/studio/predictions`)}
          className="hover:text-foreground transition-smooth"
        >
          Predictions
        </button>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="text-foreground font-medium">Batch Detail</span>
      </nav>

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Prediction Batch
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Analyze inference results and model performance
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          <Button size="sm" onClick={exportCSV}>
            <Download className="mr-2 h-4 w-4" />
            Export
          </Button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
        <BatchStatCard
          label="Total Predictions"
          value={predictions.length > 0 ? predictions.length.toLocaleString() : "0"}
          suffix="processed"
        />
        <BatchStatCard
          label="Avg. Confidence"
          value={stats.avgConfidence > 0 ? (stats.avgConfidence * 100).toFixed(1) + "%" : "—"}
          percentage={stats.avgConfidence > 0 ? Math.round(stats.avgConfidence * 100) : undefined}
        />
        <BatchStatCard
          label="Throughput"
          value={throughput ?? "—"}
          suffix={throughput ? "pred/hr" : undefined}
          icon={<Activity className="h-4 w-4 text-muted-foreground" />}
        />
        <BatchStatCard
          label="Status"
          value={statusLabel}
          suffix={predictions.length > 0 ? `${predictions.length} predictions` : undefined}
        />
      </div>

      {/* Tabs */}
      <Tabs defaultValue="results">
        <TabsList>
          <TabsTrigger value="results">Results</TabsTrigger>
          <TabsTrigger value="distribution">Distribution</TabsTrigger>
          {model?.feature_importance && (
            <TabsTrigger value="features">Feature Importance</TabsTrigger>
          )}
          {model?.model_s3_key && (
            <TabsTrigger value="shap">
              <BrainCircuit className="mr-2 h-4 w-4" />
              SHAP
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="results" className="mt-4">
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full" role="table">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-muted-foreground">
                      {predictions.length > 0 &&
                        Object.keys(predictions[0].input_data).map((key: string) => (
                          <th key={key} className="px-4 py-3 font-medium">
                            {key.replace(/_/g, " ")}
                          </th>
                        ))}
                      <th className="px-4 py-3 font-medium">Prediction</th>
                      <th className="px-4 py-3 font-medium">Confidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {predictions.map((p: any, idx: number) => (
                      <tr
                        key={p.id || idx}
                        className="border-b border-border/50 hover:bg-muted/30 transition-smooth"
                      >
                        {Object.values(p.input_data).map((val: any, vi: number) => (
                          <td key={vi} className="px-4 py-3 text-sm">
                            {String(val)}
                          </td>
                        ))}
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              String(p.output_data?.prediction).toLowerCase() === "approved" ||
                              p.output_data?.prediction === 1
                                ? "success"
                                : "secondary"
                            }
                          >
                            {String(p.output_data?.prediction)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-sm tabular-nums">
                          {p.confidence != null ? (p.confidence * 100).toFixed(1) + "%" : "\u2014"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {predictions.length === 0 && (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  No predictions in this batch yet.
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="distribution" className="mt-4">
          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-5 w-5 text-muted-foreground" />
                  <p className="text-sm font-medium">
                    {isClassification ? "Prediction Distribution" : "Prediction Histogram"}
                  </p>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  {predictions.length} predictions
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mb-5">
                {isClassification
                  ? "Count of each predicted class across the batch"
                  : `Range of predicted values across ${predictions.length} predictions`}
              </p>
              {distribution.length > 0 ? (
                <div className="space-y-6">
                  {/* Chart */}
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <RechartsBarChart data={distribution} margin={{ top: 4, right: 8, bottom: 20, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" strokeOpacity={0.4} />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                          tickLine={false}
                          axisLine={{ stroke: "hsl(var(--border))", strokeOpacity: 0.5 }}
                          angle={isClassification ? 0 : -15}
                          textAnchor={isClassification ? "middle" : "end"}
                          height={40}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                          tickLine={false}
                          axisLine={false}
                          width={32}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "hsl(var(--popover))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: "8px",
                            fontSize: "12px",
                          }}
                          formatter={(_: any, __: any, props: any) => {
                            const item = props.payload;
                            const pct = ((item.count as number) / predictions.length) * 100;
                            return [`${item.count} (${pct.toFixed(1)}%)`, "Count"];
                          }}
                        />
                        <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={48}>
                          {distribution.map((entry: any, idx: number) => {
                            let fill = "hsl(var(--primary))";
                            if (isClassification) {
                              const label = entry.label.toLowerCase();
                              if (label === "approved" || label === "1" || label === "true") fill = "#22c55e";
                              else if (label === "rejected" || label === "0" || label === "false") fill = "#ef4444";
                              else fill = "#f59e0b";
                            } else {
                              const intensity = 0.4 + (idx / Math.max(distribution.length - 1, 1)) * 0.6;
                              fill = `rgba(59, 130, 246, ${intensity})`;
                            }
                            return <Cell key={idx} fill={fill} />;
                          })}
                        </Bar>
                      </RechartsBarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Stats summary */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {isClassification ? (
                      <>
                        <div className="rounded-lg bg-muted/40 px-3 py-2 text-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Classes</p>
                          <p className="text-sm font-semibold tabular-nums mt-0.5">{distribution.length}</p>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-3 py-2 text-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Highest Class</p>
                          <p className="text-sm font-semibold tabular-nums mt-0.5 truncate max-w-full">
                            {distribution.reduce((a: any, b: any) => (a.count > b.count ? a : b)).label}
                          </p>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-3 py-2 text-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Max Count</p>
                          <p className="text-sm font-semibold tabular-nums mt-0.5">
                            {distribution.reduce((a: any, b: any) => (a.count > b.count ? a : b)).count}
                          </p>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-3 py-2 text-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Avg. Confidence</p>
                          <p className="text-sm font-semibold tabular-nums mt-0.5">
                            {stats.avgConfidence > 0 ? (stats.avgConfidence * 100).toFixed(1) + "%" : "\u2014"}
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="rounded-lg bg-muted/40 px-3 py-2 text-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Min</p>
                          <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                            {predictions.length > 0
                              ? Number(Math.min(...predictions.map((p: any) => Number(p.output_data?.prediction)).filter((v: number) => !isNaN(v)))).toFixed(2)
                              : "\u2014"}
                          </p>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-3 py-2 text-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Max</p>
                          <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                            {predictions.length > 0
                              ? Number(Math.max(...predictions.map((p: any) => Number(p.output_data?.prediction)).filter((v: number) => !isNaN(v)))).toFixed(2)
                              : "\u2014"}
                          </p>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-3 py-2 text-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Mean</p>
                          <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                            {predictions.length > 0
                              ? (predictions.reduce((s: number, p: any) => s + Number(p.output_data?.prediction ?? 0), 0) / predictions.length).toFixed(2)
                              : "\u2014"}
                          </p>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-3 py-2 text-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Median</p>
                          <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                            {predictions.length > 0
                              ? (() => {
                                  const vals = predictions.map((p: any) => Number(p.output_data?.prediction)).filter((v: number) => !isNaN(v)).sort((a: number, b: number) => a - b);
                                  const mid = Math.floor(vals.length / 2);
                                  return vals.length % 2 !== 0 ? vals[mid].toFixed(2) : ((vals[mid - 1] + vals[mid]) / 2).toFixed(2);
                                })()
                              : "\u2014"}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <BarChart3 className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
                  <p className="text-sm text-muted-foreground">No data to display.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="features" className="mt-4">
          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <ArrowUpDown className="h-5 w-5 text-muted-foreground" />
                  <p className="text-sm font-medium">Feature Importance</p>
                </div>
                {model?.feature_importance && (
                  <Badge variant="outline" className="text-[10px]">
                    Top {Math.min(Object.keys(model.feature_importance as Record<string, number>).length, 10)} of {Object.keys(model.feature_importance as Record<string, number>).length}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mb-5">
                Relative importance of each feature in the model&apos;s predictions
              </p>
              {model?.feature_importance ? (
                <div className="space-y-5">
                  {/* Horizontal bar chart */}
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <RechartsBarChart
                        data={Object.entries(model.feature_importance as Record<string, number>)
                          .sort(([, a], [, b]) => (b as number) - (a as number))
                          .slice(0, 10)
                          .map(([name, value]) => ({
                            name: name.replace(/_/g, " "),
                            value: value as number,
                          }))}
                        layout="vertical"
                        margin={{ top: 4, right: 8, bottom: 4, left: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" strokeOpacity={0.3} horizontal={false} />
                        <XAxis
                          type="number"
                          tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                          tickLine={false}
                          axisLine={{ stroke: "hsl(var(--border))", strokeOpacity: 0.5 }}
                          domain={[0, "auto"]}
                        />
                        <YAxis
                          dataKey="name"
                          type="category"
                          tick={{ fontSize: 11, fill: "hsl(var(--foreground))", fontWeight: 500 }}
                          tickLine={false}
                          axisLine={false}
                          width={120}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "hsl(var(--popover))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: "8px",
                            fontSize: "12px",
                          }}
                          formatter={(value: any) => [Number(value).toFixed(4), "Importance"]}
                          cursor={{ fill: "hsl(var(--muted))", opacity: 0.3 }}
                        />
                        <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={20}>
                          {Object.entries(model.feature_importance as Record<string, number>)
                            .sort(([, a], [, b]) => (b as number) - (a as number))
                            .slice(0, 10)
                            .map((_entry: any, idx: number, arr: any[]) => {
                              const intensity = 0.3 + ((arr.length - 1 - idx) / Math.max(arr.length - 1, 1)) * 0.7;
                              return <Cell key={idx} fill={`rgba(139, 92, 246, ${intensity})`} />;
                            })}
                        </Bar>
                      </RechartsBarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Legend */}
                  <div className="flex items-center gap-4 text-[10px] text-muted-foreground pt-1">
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-2.5 rounded-sm bg-violet-400/30" />
                      <span>Less important</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-2.5 rounded-sm bg-violet-600" />
                      <span>More important</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <ArrowUpDown className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
                  <p className="text-sm text-muted-foreground">Feature importance not available for this model.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="shap" className="mt-4 space-y-4">
          <Card>
            <CardContent className="p-6">
              <div className="flex items-start justify-between mb-1">
                <div className="flex items-center gap-2">
                  <BrainCircuit className="h-5 w-5 text-muted-foreground" />
                  <p className="text-sm font-medium">Per-Prediction SHAP Explanation</p>
                </div>
                {selectedPredictionIdx !== null && (
                  <Badge variant="secondary" className="text-[10px] font-mono">
                    Prediction #{selectedPredictionIdx + 1}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mb-5">
                Select a row to generate a SHAP waterfall explanation showing how each feature contributed to the prediction
              </p>

              {predictions.length > 0 ? (
                <div className="space-y-5">
                  {/* Prediction selector cards */}
                  <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
                    {predictions.slice(0, 20).map((p: any, idx: number) => {
                      const isSelected = selectedPredictionIdx === idx;
                      return (
                        <button
                          key={p.id || idx}
                          onClick={() => {
                            setSelectedPredictionIdx(idx);
                            shapMutation.mutate({ sampleIndex: idx });
                          }}
                          disabled={shapMutation.isPending}
                          className={cn(
                            "flex flex-col items-center justify-center gap-0.5 min-w-[64px] px-3 py-2 rounded-lg border transition-all shrink-0",
                            isSelected
                              ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                              : "border-border/60 bg-card hover:border-border hover:bg-muted/40",
                            shapMutation.isPending && "opacity-60 cursor-not-allowed"
                          )}
                        >
                          <span className={cn(
                            "text-[11px] font-semibold tabular-nums",
                            isSelected ? "text-primary" : "text-foreground"
                          )}>
                            #{idx + 1}
                          </span>
                          <span className={cn(
                            "text-[10px] font-mono tabular-nums",
                            isSelected ? "text-primary/70" : "text-muted-foreground"
                          )}>
                            {p.output_data?.prediction != null ? String(p.output_data.prediction).slice(0, 6) : "\u2014"}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Loading state */}
                  {shapMutation.isPending && (
                    <div className="h-64 rounded-xl border bg-card/50 animate-pulse flex items-center justify-center">
                      <div className="text-center space-y-2">
                        <Loader2 className="h-5 w-5 animate-spin mx-auto text-muted-foreground" />
                        <p className="text-xs text-muted-foreground">Generating SHAP explanation...</p>
                      </div>
                    </div>
                  )}

                  {/* Error state */}
                  {shapMutation.isError && (
                    <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 py-6 text-center space-y-3">
                      <AlertTriangle className="h-6 w-6 mx-auto text-rose-400" />
                      <p className="text-sm text-muted-foreground">Failed to generate SHAP explanation</p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (selectedPredictionIdx !== null) {
                            shapMutation.mutate({ sampleIndex: selectedPredictionIdx });
                          }
                        }}
                      >
                        <RefreshCw className="mr-1.5 h-3 w-3" />
                        Retry
                      </Button>
                    </div>
                  )}

                  {/* Waterfall chart + input data side by side */}
                  {shapMutation.data && (
                    <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
                      <div className="xl:col-span-3">
                        <SHAPWaterfallChart
                          base_value={shapMutation.data.base_value}
                          contributions={shapMutation.data.contributions}
                          prediction={shapMutation.data.prediction}
                        />
                      </div>

                      {/* Selected prediction details */}
                      {selectedPredictionIdx !== null && predictions[selectedPredictionIdx] && (
                        <div className="xl:col-span-2">
                          <Card className="border-border/60 h-full">
                            <CardHeader className="pb-3">
                              <CardTitle className="text-[13px] font-semibold flex items-center gap-2">
                                <Eye className="h-4 w-4 text-muted-foreground" />
                                Input Values
                              </CardTitle>
                            </CardHeader>
                            <CardContent className="p-4 pt-0">
                              <div className="space-y-1">
                                <div className="flex items-center justify-between py-1.5 border-b border-border/30">
                                  <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Prediction</span>
                                  <Badge
                                    variant={
                                      String(predictions[selectedPredictionIdx].output_data?.prediction).toLowerCase() === "approved" ||
                                      predictions[selectedPredictionIdx].output_data?.prediction === 1
                                        ? "success"
                                        : "secondary"
                                    }
                                    className="text-[10px] font-mono"
                                  >
                                    {String(predictions[selectedPredictionIdx].output_data?.prediction)}
                                  </Badge>
                                </div>
                                <div className="flex items-center justify-between py-1.5 border-b border-border/30">
                                  <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Confidence</span>
                                  <span className="text-[10px] font-mono tabular-nums">
                                    {predictions[selectedPredictionIdx].confidence != null
                                      ? (predictions[selectedPredictionIdx].confidence * 100).toFixed(1) + "%"
                                      : "\u2014"}
                                  </span>
                                </div>
                                {Object.entries(predictions[selectedPredictionIdx].input_data ?? {}).map(([key, val]) => (
                                  <div key={key} className="flex items-center justify-between py-1.5 border-b border-border/20 last:border-0">
                                    <span className="text-[11px] text-foreground truncate max-w-[55%]">{key.replace(/_/g, " ")}</span>
                                    <span className="text-[10px] font-mono text-muted-foreground tabular-nums ml-2 truncate max-w-[40%] text-right">
                                      {typeof val === "number"
                                        ? (Math.abs(val) >= 1000 ? val.toFixed(0) : Math.abs(val) >= 1 ? val.toFixed(2) : val.toFixed(4))
                                        : String(val ?? "\u2014")}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </CardContent>
                          </Card>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Empty/initial state */}
                  {!shapMutation.isPending && !shapMutation.data && !shapMutation.isError && (
                    <div className="h-40 rounded-xl border border-dashed border-border/50 flex items-center justify-center">
                      <div className="text-center space-y-2">
                        <BrainCircuit className="h-6 w-6 mx-auto text-muted-foreground/40" />
                        <p className="text-sm text-muted-foreground">
                          Click a prediction above to generate explanation
                        </p>
                        <p className="text-[10px] text-muted-foreground/50">
                          First 20 predictions shown
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-12 text-center">
                  <BrainCircuit className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
                  <p className="text-sm text-muted-foreground">No predictions available for SHAP explanation.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
