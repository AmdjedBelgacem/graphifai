"use client";

import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiClient } from "@/lib/api-client";
import { DataPreviewTable } from "@/components/dashboard/DataPreviewTable";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { DatasetHeroHeader } from "@/components/dashboard/dataset-detail/DatasetHeroHeader";
import { DatasetStatsRow } from "@/components/dashboard/dataset-detail/DatasetStatsRow";
import { DataProfileGrid } from "@/components/dashboard/dataset-detail/DataProfileGrid";
import { DatasetHealthPanel } from "@/components/dashboard/dataset-detail/DatasetHealthPanel";
import { DatasetMetadataCard } from "@/components/dashboard/dataset-detail/DatasetMetadataCard";
import { DatasetChat } from "@/components/dashboard/dataset-detail/DatasetChat";
import { DatasetCharts, type ChartData } from "@/components/dashboard/dataset-detail/DatasetCharts";
import { TargetAnalysis } from "@/components/dashboard/dataset-detail/TargetAnalysis";
import { SegmentsPanel } from "@/components/dashboard/dataset-detail/SegmentsPanel";
import { AnomaliesPanel } from "@/components/dashboard/dataset-detail/AnomaliesPanel";
import { DatasetVersions } from "@/components/dashboard/dataset-detail/DatasetVersions";
import { BarChart3, Target, Shapes, ScanSearch, Rocket, GitBranch, MessageSquare, Loader2, CheckCircle2, Clock, AlertCircle, ChevronRight } from "lucide-react";
import { MobileTopBar } from "@/components/dashboard/MobileTopBar";
import { MobileBottomNav } from "@/components/dashboard/MobileBottomNav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface DatasetDetail {
  id: string;
  name: string;
  original_filename: string;
  file_format: string;
  file_size_bytes: number;
  description: string | null;
  row_count: number | null;
  column_count: number | null;
  status: string;
  created_at: string;
  updated_at: string;
  is_training: boolean;
  profile: Record<string, unknown> | null;
  cleaning_report: Record<string, unknown> | null;
  ai_summary: {
    summary?: string;
    feature_suggestions?: string[];
    potential_issues?: string[];
    is_fallback?: boolean;
    quality_score?: number;
    visualizations?: Array<{
      type: string;
      title: string;
      data: Record<string, unknown>;
      options?: Record<string, unknown>;
    }>;
  } | null;
  chat_history: Array<{
    role: "user" | "assistant";
    content: string;
    timestamp: string;
  }> | null;
}

interface PreviewData {
  columns: string[];
  dtypes: Record<string, string>;
  rows: Array<Record<string, unknown>>;
  total_rows: number;
  offset: number;
  limit: number;
}

interface LineageData {
  dataset: { id: string; name: string; created_at: string | null; uploader_id: string | null };
  models_trained: Array<{
    id: string; name: string; algorithm: string; status: string;
    metrics: Record<string, number> | null; created_at: string | null;
  }>;
}

function getQualityScore(summary: DatasetDetail["ai_summary"] | null | undefined): number {
  if (summary?.quality_score) return summary.quality_score;
  const issues = summary?.potential_issues?.length ?? 0;
  return Math.max(0, Math.min(100, 100 - issues * 2.5));
}

function parseAnomalies(
  cleaningReport: Record<string, unknown> | null | undefined,
): Array<{ text: string; column: string; detail?: string }> {
  if (!cleaningReport) return [];
  const anomalies: Array<{ text: string; column: string; detail?: string }> = [];
  const missing = cleaningReport.missing_values as Array<{ column: string; count: number }> | undefined;
  const outliers = cleaningReport.outliers as Array<{ column: string; count: number }> | undefined;
  if (missing) {
    missing.slice(0, 3).forEach((m) => {
      anomalies.push({ text: `${m.count} missing values in`, column: m.column });
    });
  }
  if (outliers) {
    outliers.slice(0, 2).forEach((o) => {
      anomalies.push({ text: "Outliers detected in", column: o.column, detail: `(n=${o.count})` });
    });
  }
  return anomalies;
}

function ModelStatusBadge({ status }: { status: string }) {
  if (status === "completed") return <Badge variant="success" className="text-[9px] px-1.5 py-0 h-3.5"><CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />Done</Badge>;
  if (status === "running" || status === "pending") return <Badge variant="warning" className="text-[9px] px-1.5 py-0 h-3.5"><Clock className="h-2.5 w-2.5 mr-0.5" />Running</Badge>;
  return <Badge variant="destructive" className="text-[9px] px-1.5 py-0 h-3.5"><AlertCircle className="h-2.5 w-2.5 mr-0.5" />Failed</Badge>;
}

export default function DatasetDetailPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const slug = params.workspaceSlug as string;
  const datasetId = params.datasetId as string;

  const { data: dataset, isLoading } = useQuery({
    queryKey: ["dataset", datasetId],
    queryFn: () => apiClient.get<DatasetDetail>(`/workspaces/${slug}/datasets/${datasetId}`),
  });

  const [previewPage, setPreviewPage] = useState(1);
  const previewPageSize = 50;

  const { data: preview, isLoading: previewLoading } = useQuery({
    queryKey: ["dataset-preview", datasetId, previewPage],
    queryFn: () => apiClient.get<PreviewData>(
      `/workspaces/${slug}/datasets/${datasetId}/preview?rows=${previewPageSize}&offset=${(previewPage - 1) * previewPageSize}`
    ),
    enabled: dataset?.status === "completed",
  });

  const { data: lineage, isLoading: lineageLoading } = useQuery({
    queryKey: ["dataset-lineage", datasetId],
    queryFn: () => apiClient.get<LineageData>(`/workspaces/${slug}/datasets/${datasetId}/lineage`),
  });

  const ds = dataset;
  const qualityScore = getQualityScore(ds?.ai_summary);
  const anomalies = parseAnomalies(ds?.cleaning_report);
  const features = ds?.ai_summary?.feature_suggestions ?? [];

  const handleDeployToTraining = () => {
    router.push(`/w/${slug}/studio/models/train?dataset=${datasetId}`);
  };

  const handleRename = async (newName: string) => {
    try {
      await apiClient.patch(`/workspaces/${slug}/datasets/${datasetId}`, {
        body: { name: newName },
      });
      toast.success("Dataset renamed");
      queryClient.invalidateQueries({ queryKey: ["dataset", datasetId] });
    } catch {
      toast.error("Failed to rename dataset");
    }
  };

  if (isLoading) {
    return (
      <>
        <MobileTopBar />
        <div className="dashboard-content space-y-4">
          <Skeleton className="h-28 w-full rounded-xl" />
          <div className="dataset-stats-grid">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="border-border/40">
                <CardContent className="p-4 space-y-2">
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="h-7 w-12" />
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="dataset-detail-grid">
            <Skeleton className="h-96 w-full rounded-xl" />
            <div className="space-y-3">
              <Skeleton className="h-64 w-full rounded-xl" />
              <Skeleton className="h-48 w-full rounded-xl" />
            </div>
          </div>
        </div>
        <MobileBottomNav slug={slug} />
      </>
    );
  }

  return (
    <>
      <MobileTopBar />
      <div className="dashboard-content space-y-4">
        {/* 1. Hero Header */}
        <DatasetHeroHeader
          slug={slug}
          datasetId={datasetId}
          name={ds?.name ?? "Dataset"}
          description={ds?.description ?? null}
          fileFormat={ds?.file_format ?? "csv"}
          status={ds?.status ?? "pending"}
          createdAt={ds?.created_at ?? null}
          onDeployToTraining={handleDeployToTraining}
          onRename={handleRename}
        />

        {/* 2. Stats Ring Row */}
        <DatasetStatsRow
          rowCount={ds?.row_count ?? null}
          columnCount={ds?.column_count ?? null}
          qualityScore={qualityScore}
          fileSizeBytes={ds?.file_size_bytes ?? 0}
        />

        {/* 3. Two-Column Content */}
        <div className="dataset-detail-grid">
          {/* Left: Tabs */}
          <div className="animate-fade-in-up flex flex-col min-w-0" style={{ animationDelay: "250ms", minHeight: "calc(100vh - 280px)" }}>
            <Card className="border-border/40 bg-card/60 overflow-hidden flex flex-col flex-1 min-w-0">
              <Tabs defaultValue="preview" className="flex flex-col flex-1 min-w-0">
                {/* Tab toolbar */}
                <div className="flex items-center border-b border-border/40 px-1">
                  <TabsList className="w-full justify-start rounded-none border-none bg-transparent p-0 h-auto">
                    <TabsTrigger
                      value="preview"
                      className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none px-3 py-2.5 text-[11px] font-medium"
                    >
                      Preview
                    </TabsTrigger>
                    <TabsTrigger
                      value="profile"
                      className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none px-3 py-2.5 text-[11px] font-medium"
                    >
                      <BarChart3 className="h-3 w-3 mr-1" />
                      Data Profile
                    </TabsTrigger>
                    <TabsTrigger
                      value="charts"
                      className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none px-3 py-2.5 text-[11px] font-medium"
                    >
                      <BarChart3 className="h-3 w-3 mr-1" />
                      Charts
                    </TabsTrigger>
                    <TabsTrigger
                      value="target"
                      className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none px-3 py-2.5 text-[11px] font-medium"
                    >
                      <Target className="h-3 w-3 mr-1" />
                      Target
                    </TabsTrigger>
                    <TabsTrigger
                      value="segments"
                      className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none px-3 py-2.5 text-[11px] font-medium"
                    >
                      <Shapes className="h-3 w-3 mr-1" />
                      Segments
                    </TabsTrigger>
                    <TabsTrigger
                      value="anomalies"
                      className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none px-3 py-2.5 text-[11px] font-medium"
                    >
                      <ScanSearch className="h-3 w-3 mr-1" />
                      Unusual rows
                    </TabsTrigger>
                    <TabsTrigger
                      value="chat"
                      className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none px-3 py-2.5 text-[11px] font-medium"
                    >
                      <MessageSquare className="h-3 w-3 mr-1" />
                      Chat
                    </TabsTrigger>
                    <TabsTrigger
                      value="lineage"
                      className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none px-3 py-2.5 text-[11px] font-medium"
                    >
                      <GitBranch className="h-3 w-3 mr-1" />
                      Lineage
                    </TabsTrigger>
                    <TabsTrigger
                      value="versions"
                      className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none px-3 py-2.5 text-[11px] font-medium"
                    >
                      <GitBranch className="h-3 w-3 mr-1" />
                      Versions
                    </TabsTrigger>
                  </TabsList>
                  <span className="text-[10px] text-muted-foreground/50 pr-2 hidden md:block shrink-0">
                    {preview?.rows?.length ?? 0}/{(preview?.total_rows ?? ds?.row_count ?? 0).toLocaleString()} rows
                  </span>
                </div>

                {/* Preview Tab */}
                <TabsContent value="preview" className="mt-0 flex-1 overflow-hidden flex flex-col min-h-0 min-w-0">
                  {previewLoading ? (
                    <div className="p-3 space-y-1.5">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <Skeleton key={i} className="h-3 w-full" />
                      ))}
                    </div>
                  ) : preview ? (
                    <DataPreviewTable
                      columns={preview.columns}
                      rows={preview.rows}
                      totalRows={preview.total_rows}
                      displayedRows={preview.rows.length}
                      page={previewPage}
                      pageSize={previewPageSize}
                      totalPages={Math.ceil((preview.total_rows || 1) / previewPageSize)}
                      onPageChange={setPreviewPage}
                    />
                  ) : (
                    <div className="py-10 text-center text-[11px] text-muted-foreground">
                      {ds?.status === "completed" ? "Loading preview..." : "Analysis must complete before preview is available"}
                    </div>
                  )}
                </TabsContent>

                {/* Data Profile Tab */}
                <TabsContent value="profile" className="mt-0">
                  <div className="p-4">
                    <DataProfileGrid
                      profile={ds?.profile ?? null}
                      totalRows={ds?.row_count ?? 0}
                    />
                  </div>
                </TabsContent>

                {/* Charts Tab */}
                <TabsContent value="charts" className="mt-0">
                  <DatasetCharts
                    visualizations={(ds?.profile?.charts as ChartData[] | undefined) ?? ds?.ai_summary?.visualizations ?? []}
                    missingPatterns={
                      ((ds?.profile?.missing_summary as { patterns?: { columns: string[]; rows: number; pct: number }[] } | undefined)
                        ?.patterns) ?? []
                    }
                    totalRows={ds?.row_count ?? undefined}
                  />
                </TabsContent>

                {/* Target Tab */}
                <TabsContent value="target" className="mt-0">
                  {ds?.status === "completed" ? (
                    <TargetAnalysis
                      slug={slug}
                      datasetId={datasetId}
                      columns={((ds?.profile?.columns as Array<{ name: string }>) ?? []).map((c) => c.name)}
                    />
                  ) : (
                    <div className="py-10 text-center text-[11px] text-muted-foreground">Available once analysis completes.</div>
                  )}
                </TabsContent>

                {/* Segments Tab */}
                <TabsContent value="segments" className="mt-0">
                  {ds?.status === "completed" ? (
                    <SegmentsPanel slug={slug} datasetId={datasetId} datasetName={ds?.name} />
                  ) : (
                    <div className="py-10 text-center text-[11px] text-muted-foreground">Available once analysis completes.</div>
                  )}
                </TabsContent>

                {/* Unusual rows Tab */}
                <TabsContent value="anomalies" className="mt-0">
                  {ds?.status === "completed" ? (
                    <AnomaliesPanel slug={slug} datasetId={datasetId} datasetName={ds?.name} />
                  ) : (
                    <div className="py-10 text-center text-[11px] text-muted-foreground">Available once analysis completes.</div>
                  )}
                </TabsContent>

                {/* Chat Tab */}
                <TabsContent value="chat" className="mt-0 flex-1 min-h-0 h-full">
                  <DatasetChat
                    slug={slug}
                    datasetId={datasetId}
                    datasetName={ds?.name ?? "Dataset"}
                    summary={ds?.ai_summary ?? null}
                    columns={(ds?.profile?.columns as Array<{ name: string; dtype: string }>) ?? []}
                    rowCount={ds?.row_count ?? null}
                    chatHistory={(ds?.chat_history as Array<{ role: "user" | "assistant"; content: string; timestamp: string }>) ?? []}
                  />
                </TabsContent>

                {/* Versions Tab */}
                <TabsContent value="versions" className="mt-0">
                  <div className="p-4">
                    <DatasetVersions slug={slug} datasetId={datasetId} />
                  </div>
                </TabsContent>

                {/* Lineage Tab */}
                <TabsContent value="lineage" className="mt-0">
                  <div className="p-4 space-y-3">
                    {lineageLoading ? (
                      <div className="flex items-center justify-center py-8">
                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground/40" />
                      </div>
                    ) : (
                      <>
                        {/* Source node */}
                        <div className="flex items-center gap-3 p-3 rounded-lg bg-primary/5 border border-primary/10">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                            <svg className="h-4 w-4 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <ellipse cx="12" cy="5" rx="9" ry="3" />
                              <path d="M3 5V19A9 3 0 0 0 21 19V5" />
                              <path d="M3 12A9 3 0 0 0 21 12" />
                            </svg>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[12px] font-semibold text-foreground truncate">{ds?.name}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {ds?.row_count?.toLocaleString()} rows · {ds?.column_count} columns
                            </p>
                          </div>
                        </div>

                        {/* Connector */}
                        <div className="flex items-center gap-2 pl-5">
                          <div className="w-px h-5 bg-border/50" />
                          <div className="h-px flex-1 border-t border-dashed border-border/50" />
                        </div>

                        {/* Models */}
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                            Derived Models ({lineage?.models_trained?.length ?? 0})
                          </p>
                          {lineage?.models_trained && lineage.models_trained.length > 0 ? (
                            <div className="space-y-1.5">
                              {lineage.models_trained.map((m) => (
                                <button
                                  key={m.id}
                                  onClick={() => router.push(`/w/${slug}/studio/models/${m.id}`)}
                                  className="w-full flex items-center gap-3 rounded-lg border border-border/30 p-3 text-left hover:bg-muted/30 hover:border-border/50 transition-smooth group"
                                >
                                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted/50 group-hover:bg-primary/10 transition-smooth">
                                    <BarChart3 className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-smooth" />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[12px] font-medium text-foreground truncate">{m.name}</span>
                                      <ModelStatusBadge status={m.status} />
                                    </div>
                                    <p className="text-[10px] text-muted-foreground">
                                      {m.algorithm} · {m.metrics?.accuracy ? `${(m.metrics.accuracy * 100).toFixed(1)}% accuracy` : "No metrics"}
                                    </p>
                                  </div>
                                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/20 group-hover:text-muted-foreground/60 transition-smooth" />
                                </button>
                              ))}
                            </div>
                          ) : (
                            <div className="rounded-lg border border-dashed border-border/30 p-6 text-center">
                              <BarChart3 className="h-6 w-6 mx-auto text-muted-foreground/15 mb-2" />
                              <p className="text-[11px] text-muted-foreground/50 mb-2">No models trained on this dataset yet</p>
                              <Button variant="ghost" size="sm" className="h-7 text-[10px] text-primary" onClick={handleDeployToTraining}>
                                <Rocket className="h-3 w-3 mr-1" />
                                Train your first model
                              </Button>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </TabsContent>
              </Tabs>
            </Card>
          </div>

          {/* Right: Sidebar */}
          <div className="space-y-3">
            <DatasetHealthPanel
              qualityScore={qualityScore}
              anomalies={anomalies}
              suggestedFeatures={features}
              isFallback={ds?.ai_summary?.is_fallback}
            />
            <DatasetMetadataCard
              fileFormat={ds?.file_format ?? "csv"}
              fileSizeBytes={ds?.file_size_bytes ?? 0}
              columnCount={ds?.column_count ?? null}
              rowCount={ds?.row_count ?? null}
              createdAt={ds?.created_at ?? null}
              status={ds?.status ?? "pending"}
            />
          </div>
        </div>
      </div>
      <MobileBottomNav slug={slug} />
    </>
  );
}
