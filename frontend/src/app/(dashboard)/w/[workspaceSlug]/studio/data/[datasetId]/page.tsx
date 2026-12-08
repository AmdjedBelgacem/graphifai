"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlertTriangle, BarChart3, Check, GitBranch, Lightbulb, MessageSquare, Pencil, Rocket, Shapes, Target, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { formatBytes, formatDate } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { StatusLabel, primaryMetric } from "@/components/dashboard/StatusLabel";
import { DataPreviewTable } from "@/components/dashboard/DataPreviewTable";
import { DataProfileGrid } from "@/components/dashboard/dataset-detail/DataProfileGrid";
import { DatasetChat } from "@/components/dashboard/dataset-detail/DatasetChat";
import { DatasetCharts, type ChartData } from "@/components/dashboard/dataset-detail/DatasetCharts";
import { TargetAnalysis } from "@/components/dashboard/dataset-detail/TargetAnalysis";
import { SegmentsPanel } from "@/components/dashboard/dataset-detail/SegmentsPanel";
import { AnomaliesPanel } from "@/components/dashboard/dataset-detail/AnomaliesPanel";
import { DatasetVersions } from "@/components/dashboard/dataset-detail/DatasetVersions";
import { PreparePanel } from "@/components/dashboard/dataset-detail/PreparePanel";
import { ExportDropdown } from "@/components/dashboard/dataset-detail/ExportDropdown";
import { getQualityLabel } from "@/components/dashboard/dataset-detail/QualityRing";
import {
  MainPane, InspectorSection, Properties, Section, Group, EmptyState, Notice, InlineBar, ListRow, RowDot, statusTone, TextInput,
} from "@/components/workbench";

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
  parent_dataset_id?: string | null;
  recipe?: { steps: Array<{ op: string } & Record<string, unknown>> } | null;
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

/**
 * Quality out of 100: the AI summary's score when it gives a number, otherwise
 * 100 − 2 × the share of missing cells (the same rule as the PowerPoint export).
 * null when neither exists, so the page never shows an invented score.
 */
function getQualityScore(ds: DatasetDetail | undefined): number | null {
  const ai = ds?.ai_summary?.quality_score;
  if (typeof ai === "number" && Number.isFinite(ai)) return Math.max(0, Math.min(100, ai));
  const ms = ds?.profile?.missing_summary as { overall_missing_pct?: number } | undefined;
  if (typeof ms?.overall_missing_pct === "number") return Math.max(0, Math.min(100, 100 - ms.overall_missing_pct * 2));
  return null;
}

function toStringList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : JSON.stringify(x)));
  if (v && typeof v === "object") return Object.values(v).flatMap((x) => (Array.isArray(x) ? x : [x])).map((x) => (typeof x === "string" ? x : JSON.stringify(x)));
  return typeof v === "string" && v ? [v] : [];
}

function parseAnomalies(
  cleaningReport: Record<string, unknown> | null | undefined,
): Array<{ text: string; column: string; detail?: string }> {
  if (!cleaningReport) return [];
  const anomalies: Array<{ text: string; column: string; detail?: string }> = [];
  type Item = { column: string; count?: number; missing_count?: number; outlier_count?: number; missing_pct?: number; outlier_pct?: number };
  const missing = cleaningReport.missing_values as Item[] | undefined;
  const outliers = cleaningReport.outliers as Item[] | undefined;
  if (Array.isArray(missing)) {
    missing.slice(0, 3).forEach((m) => {
      const n = m.missing_count ?? m.count;
      anomalies.push({
        text: n != null ? `${n.toLocaleString()} missing values in` : "Missing values in",
        column: m.column,
        detail: m.missing_pct != null ? `(${m.missing_pct}% of rows)` : undefined,
      });
    });
  }
  if (Array.isArray(outliers)) {
    outliers.slice(0, 2).forEach((o) => {
      const n = o.outlier_count ?? o.count;
      anomalies.push({
        text: n != null ? `${n.toLocaleString()} unusually large or small values in` : "Outliers in",
        column: o.column,
      });
    });
  }
  return anomalies;
}

function Unavailable({ status }: { status?: string }) {
  return (
    <Group>
      <EmptyState
        title={status === "failed" ? "Analysis failed" : "Still analysing"}
        description={status === "failed" ? "This file could not be read. Try uploading it again." : "This appears as soon as the analysis finishes."}
      />
    </Group>
  );
}

/** The title, with an inline rename. */
function EditableTitle({ name, onRename }: { name: string; onRename: (n: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  if (!editing) {
    return (
      <span className="group inline-flex items-center gap-2">
        {name}
        <button
          onClick={() => { setValue(name); setEditing(true); }}
          className="rounded-full p-1 text-muted-foreground opacity-60 transition hover:bg-fill hover:opacity-100"
          aria-label="Rename"
          data-tour="dataset-rename"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </span>
    );
  }
  const save = () => { if (value.trim() && value.trim() !== name) onRename(value.trim()); setEditing(false); };
  return (
    <span className="flex items-center gap-1.5">
      <TextInput autoFocus value={value} onChange={(e) => setValue(e.target.value)} aria-label="Dataset name"
        onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEditing(false); }}
        className="h-8 max-w-sm text-section" />
      <button onClick={save} className="rounded-full p-1.5 text-primary hover:bg-fill" aria-label="Save name"><Check className="h-4 w-4" /></button>
      <button onClick={() => setEditing(false)} className="rounded-full p-1.5 text-muted-foreground hover:bg-fill" aria-label="Cancel"><X className="h-4 w-4" /></button>
    </span>
  );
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
  const qualityScore = getQualityScore(ds);
  const anomalies = parseAnomalies(ds?.cleaning_report);
  // The AI summary is model output: only trust arrays (a provider may return an object or text).
  const features = toStringList(ds?.ai_summary?.feature_suggestions);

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
      <div className="flex h-full flex-1 flex-col gap-4 bg-card p-7">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-5 w-96" />
        <Skeleton className="mt-6 h-[50dvh] w-full rounded-[12px]" />
      </div>
    );
  }

  const done = ds?.status === "completed";
  const base = `/w/${slug}/studio`;
  const charts = (ds?.profile?.charts as ChartData[] | undefined) ?? ds?.ai_summary?.visualizations ?? [];
  const missingPatterns =
    ((ds?.profile?.missing_summary as { patterns?: { columns: string[]; rows: number; pct: number }[] } | undefined)?.patterns) ?? [];
  const issues = Array.isArray(ds?.ai_summary?.potential_issues) ? ds!.ai_summary!.potential_issues!.map(String) : [];
  const models = lineage?.models_trained ?? [];

  const inspector = (
    <>
      <InspectorSection title="Quality" tour="dataset-quality">
        {qualityScore == null ? (
          <p className="text-subhead text-muted-foreground">Not scored yet.</p>
        ) : (
          <div className="space-y-2">
            <p className="flex items-baseline gap-2">
              <span className="text-[28px] font-semibold leading-none tabular-nums">{Math.round(qualityScore)}</span>
              <span className="text-subhead text-muted-foreground">of 100 · {getQualityLabel(qualityScore)}</span>
            </p>
            <InlineBar value={qualityScore / 100} />
          </div>
        )}
      </InspectorSection>
      <InspectorSection title="File" tour="dataset-file">
        <Properties
          items={[
            { label: "Rows", value: ds?.row_count?.toLocaleString() ?? "—" },
            { label: "Columns", value: ds?.column_count ?? "—" },
            { label: "Format", value: (ds?.file_format ?? "—").toUpperCase() },
            { label: "Size", value: formatBytes(ds?.file_size_bytes ?? 0) },
            { label: "Source file", value: <span className="break-all">{ds?.original_filename}</span> },
            { label: "Added", value: formatDate(ds?.created_at) },
          ]}
        />
      </InspectorSection>
      {(anomalies.length > 0 || issues.length > 0) && (
        <InspectorSection title="What we noticed" tour="dataset-noticed">
          <ul className="space-y-2">
            {anomalies.map((a, i) => (
              <li key={`a${i}`} className="flex gap-2 text-subhead">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                <span>{a.text} <span className="font-medium">{a.column}</span>{a.detail ? <span className="text-muted-foreground"> {a.detail}</span> : null}</span>
              </li>
            ))}
            {issues.slice(0, 4).map((t, i) => (
              <li key={`i${i}`} className="flex gap-2 text-subhead">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </InspectorSection>
      )}
      {ds?.ai_summary?.summary && (
        <InspectorSection tour="dataset-summary" title={ds.ai_summary.is_fallback ? "Summary (no AI provider set)" : "Summary"}>
          <p className="text-subhead leading-relaxed text-muted-foreground">{ds.ai_summary.summary}</p>
        </InspectorSection>
      )}
      {features.length > 0 && (
        <InspectorSection title="Ideas" tour="dataset-ideas">
          <ul className="space-y-2">
            {features.slice(0, 5).map((f, i) => (
              <li key={i} className="flex gap-2 text-subhead">
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </InspectorSection>
      )}
      <InspectorSection tour="dataset-models" title={`Models trained on it${models.length ? ` · ${models.length}` : ""}`}>
        {models.length === 0 ? (
          <p className="text-subhead text-muted-foreground">None yet.</p>
        ) : (
          <div className="-mx-2 space-y-px">
            {models.map((m) => {
              const pm = primaryMetric("", m.metrics ?? undefined);
              return (
                <ListRow key={m.id} href={`${base}/models/${m.id}`} title={m.name}
                  subtitle={<span className="flex items-center gap-1.5"><RowDot tone={statusTone(m.status)} />{m.algorithm.replace(/_/g, " ")}</span>}
                  trailing={pm.value != null ? pm.value.toFixed(3) : undefined} />
              );
            })}
          </div>
        )}
      </InspectorSection>
    </>
  );

  return (
    <Tabs defaultValue="preview" className="flex h-full min-h-0 min-w-0 flex-1">
      <MainPane
        title={<EditableTitle name={ds?.name ?? "Dataset"} onRename={handleRename} />}
        meta={
          <>
            <StatusLabel status={ds?.status ?? "pending"} />
            {done && <span>{ds?.row_count?.toLocaleString()} rows · {ds?.column_count} columns</span>}
            {ds?.description && <span className="truncate">{ds.description}</span>}
          </>
        }
        back={{ href: `${base}/data`, label: "Data" }}
        actions={
          <>
            <span data-tour="dataset-export" className="inline-flex"><ExportDropdown slug={slug} datasetId={datasetId} datasetName={ds?.name ?? "dataset"} /></span>
            <Button size="sm" variant="primary" onClick={handleDeployToTraining} disabled={!done} data-tour="dataset-train">
              <Rocket className="h-3.5 w-3.5" />
              Train a model
            </Button>
          </>
        }
        tabs={
          <TabsList>
            <TabsTrigger value="preview">Preview</TabsTrigger>
            <TabsTrigger value="columns"><BarChart3 className="h-3.5 w-3.5" />Columns</TabsTrigger>
            <TabsTrigger value="prepare"><Wand2 className="h-3.5 w-3.5" />Prepare</TabsTrigger>
            <TabsTrigger value="target"><Target className="h-3.5 w-3.5" />Target</TabsTrigger>
            <TabsTrigger value="patterns"><Shapes className="h-3.5 w-3.5" />Patterns</TabsTrigger>
            <TabsTrigger value="chat"><MessageSquare className="h-3.5 w-3.5" />Chat</TabsTrigger>
            <TabsTrigger value="history"><GitBranch className="h-3.5 w-3.5" />History</TabsTrigger>
          </TabsList>
        }
        inspector={inspector}
      >
        <TabsContent value="preview" className="space-y-4" data-tour="dataset-preview">
          {!done ? (
            <Unavailable status={ds?.status} />
          ) : previewLoading || !preview ? (
            <Skeleton className="h-[50dvh] rounded-[12px]" />
          ) : (
            <DataPreviewTable
              columns={preview.columns}
              rows={preview.rows}
              totalRows={preview.total_rows}
              displayedRows={preview.rows.length}
              page={previewPage}
              pageSize={previewPageSize}
              totalPages={Math.ceil((preview.total_rows || 1) / previewPageSize)}
              onPageChange={setPreviewPage}
              maxHeight="min(calc(100dvh - 300px), 62dvh)"
            />
          )}
        </TabsContent>

        <TabsContent value="columns" className="space-y-8">
          <Section tour="dataset-columns" title="Every column" description="Type, how complete it is, and what it holds.">
            <DataProfileGrid profile={ds?.profile ?? null} totalRows={ds?.row_count ?? 0} />
          </Section>
          <Section tour="dataset-charts" title="Charts" description="One chart per column, how columns relate, and which go missing together.">
            <DatasetCharts visualizations={charts} missingPatterns={missingPatterns} totalRows={ds?.row_count ?? undefined} />
          </Section>
        </TabsContent>

        <TabsContent value="prepare" data-tour="dataset-prepare">
          {done ? (
            <PreparePanel slug={slug} datasetId={datasetId} datasetName={ds?.name} parentId={ds?.parent_dataset_id} recipe={ds?.recipe} />
          ) : (
            <Unavailable status={ds?.status} />
          )}
        </TabsContent>

        <TabsContent value="target" data-tour="dataset-target">
          {done ? (
            <TargetAnalysis slug={slug} datasetId={datasetId}
              columns={((ds?.profile?.columns as Array<{ name: string }>) ?? []).map((c) => c.name)} />
          ) : (
            <Unavailable status={ds?.status} />
          )}
        </TabsContent>

        <TabsContent value="patterns" className="space-y-10">
          {done ? (
            <>
              <Section tour="dataset-segments" title="Segments" description="Groups of rows that look alike, and what sets each apart.">
                <SegmentsPanel slug={slug} datasetId={datasetId} datasetName={ds?.name} />
              </Section>
              <Section tour="dataset-unusual" title="Unusual rows" description="Rows that stand apart from the rest, and why.">
                <AnomaliesPanel slug={slug} datasetId={datasetId} datasetName={ds?.name} />
              </Section>
            </>
          ) : (
            <Unavailable status={ds?.status} />
          )}
        </TabsContent>

        <TabsContent value="chat" data-tour="dataset-chat">
          <DatasetChat
            slug={slug}
            datasetId={datasetId}
            datasetName={ds?.name ?? "this dataset"}
            summary={ds?.ai_summary ?? null}
            columns={(ds?.profile?.columns as Array<{ name: string; dtype: string }>) ?? []}
            rowCount={ds?.row_count ?? null}
            chatHistory={(ds?.chat_history as Array<{ role: "user" | "assistant"; content: string; timestamp: string }>) ?? []}
          />
        </TabsContent>

        <TabsContent value="history" className="space-y-8">
          <Section tour="dataset-versions" title="Versions" description="Each upload of this dataset, and what changed between them.">
            <DatasetVersions slug={slug} datasetId={datasetId} />
          </Section>
          <Section tour="dataset-lineage" title="Lineage" description="Where this data came from and the models trained on it.">
            {ds?.parent_dataset_id && (
              <Notice tone="info" title="Prepared from another dataset">
                <Link href={`${base}/data/${ds.parent_dataset_id}`} className="text-link hover:underline">Open the source dataset</Link>
              </Notice>
            )}
            {lineageLoading ? (
              <Skeleton className="h-24 rounded-[12px]" />
            ) : models.length === 0 ? (
              <Group>
                <EmptyState title="No models yet" description="Models trained on this data are listed here."
                  action={done && <Button size="sm" variant="secondary" onClick={handleDeployToTraining}>Train a model</Button>} />
              </Group>
            ) : (
              <Group rows>
                {models.map((m) => {
                  const pm = primaryMetric("", m.metrics ?? undefined);
                  return (
                    <button key={m.id} onClick={() => router.push(`${base}/models/${m.id}`)}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-fill">
                      <RowDot tone={statusTone(m.status)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-callout font-medium">{m.name}</span>
                        <span className="block text-subhead text-muted-foreground">{m.algorithm.replace(/_/g, " ")} · {formatDate(m.created_at)}</span>
                      </span>
                      <span className="text-subhead tabular-nums text-muted-foreground">{pm.value != null ? `${pm.label} ${pm.value.toFixed(3)}` : "—"}</span>
                    </button>
                  );
                })}
              </Group>
            )}
          </Section>
        </TabsContent>
      </MainPane>
    </Tabs>
  );
}
