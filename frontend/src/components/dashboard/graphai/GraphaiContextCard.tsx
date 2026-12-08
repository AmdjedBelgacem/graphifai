"use client";

import { BarChart3, Brain, Database, Layers } from "lucide-react";
import type { GraphaiElementContext } from "@/contexts/GraphaiContext";

const TYPE_ICONS: Record<string, typeof Brain> = {
  model_card: Brain,
  dataset_card: Database,
  prediction_batch: Layers,
};

function ModelDetails({ data }: { data: Record<string, any> }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-subhead">
      <div className="flex justify-between"><span className="text-muted-foreground">Algorithm</span><span className="font-medium">{data.algorithm || "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Task</span><span className="font-medium">{data.task || "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Status</span><span className={`font-medium ${data.status === "completed" ? "text-success" : data.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{data.status || "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Version</span><span className="font-mono">v{data.version ?? "—"}</span></div>
      {data.target_column && <div className="flex justify-between col-span-2"><span className="text-muted-foreground">Target</span><span className="font-mono">{data.target_column}</span></div>}
    </div>
  );
}

function DatasetDetails({ data }: { data: Record<string, any> }) {
  const size = data.file_size_bytes ? `${(data.file_size_bytes / 1024 / 1024).toFixed(1)} MB` : "—";
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-subhead">
      <div className="flex justify-between"><span className="text-muted-foreground">Format</span><span className="font-medium">{data.file_format || "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Size</span><span className="font-mono">{size}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Rows</span><span className="font-mono">{data.row_count?.toLocaleString() ?? "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Columns</span><span className="font-mono">{data.column_count ?? "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Status</span><span className={`font-medium ${data.status === "completed" ? "text-success" : "text-muted-foreground"}`}>{data.status || "—"}</span></div>
    </div>
  );
}

function BatchDetails({ data }: { data: Record<string, any> }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-subhead">
      <div className="flex justify-between"><span className="text-muted-foreground">Rows</span><span className="font-mono">{data.row_count?.toLocaleString() ?? "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Status</span><span className={`font-medium ${data.status === "completed" ? "text-success" : "text-muted-foreground"}`}>{data.status || "—"}</span></div>
    </div>
  );
}

const DETAILS_MAP: Record<string, React.ComponentType<{ data: Record<string, any> }>> = {
  model_card: ModelDetails,
  dataset_card: DatasetDetails,
  prediction_batch: BatchDetails,
};

export function GraphaiContextCard({ context }: { context: GraphaiElementContext }) {
  const Icon = TYPE_ICONS[context.type] || BarChart3;
  const Details = DETAILS_MAP[context.type];

  return (
    <div className="shrink-0 bg-background px-4 py-3 hairline-b">
      <div className="mb-2 flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p className="min-w-0 flex-1 truncate text-callout font-medium text-foreground">{context.label}</p>
      </div>
      {Details && <Details data={context.data} />}
    </div>
  );
}
