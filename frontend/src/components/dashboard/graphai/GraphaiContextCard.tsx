"use client";

import { BarChart3, Brain, Database, Layers } from "lucide-react";
import type { GraphaiElementContext } from "@/contexts/GraphaiContext";

const TYPE_ICONS: Record<string, typeof Brain> = {
  model_card: Brain,
  dataset_card: Database,
  prediction_batch: Layers,
};

const TYPE_COLORS: Record<string, string> = {
  model_card: "from-amber-500/20 to-amber-500/5 text-amber-500 ring-amber-500/20",
  dataset_card: "from-cyan-500/20 to-cyan-500/5 text-cyan-500 ring-cyan-500/20",
  prediction_batch: "from-purple-500/20 to-purple-500/5 text-purple-500 ring-purple-500/20",
};

function ModelDetails({ data }: { data: Record<string, any> }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
      <div className="flex justify-between"><span className="text-muted-foreground/50">Algorithm</span><span className="font-medium">{data.algorithm || "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground/50">Task</span><span className="font-medium">{data.task || "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground/50">Status</span><span className={`font-medium ${data.status === "completed" ? "text-emerald-400" : data.status === "failed" ? "text-red-400" : "text-muted-foreground"}`}>{data.status || "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground/50">Version</span><span className="font-mono">v{data.version ?? "—"}</span></div>
      {data.target_column && <div className="flex justify-between col-span-2"><span className="text-muted-foreground/50">Target</span><span className="font-mono text-xs">{data.target_column}</span></div>}
    </div>
  );
}

function DatasetDetails({ data }: { data: Record<string, any> }) {
  const size = data.file_size_bytes ? `${(data.file_size_bytes / 1024 / 1024).toFixed(1)} MB` : "—";
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
      <div className="flex justify-between"><span className="text-muted-foreground/50">Format</span><span className="font-medium uppercase">{data.file_format || "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground/50">Size</span><span className="font-mono">{size}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground/50">Rows</span><span className="font-mono">{data.row_count?.toLocaleString() ?? "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground/50">Columns</span><span className="font-mono">{data.column_count ?? "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground/50">Status</span><span className={`font-medium ${data.status === "completed" ? "text-emerald-400" : "text-muted-foreground"}`}>{data.status || "—"}</span></div>
    </div>
  );
}

function BatchDetails({ data }: { data: Record<string, any> }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
      <div className="flex justify-between"><span className="text-muted-foreground/50">Rows</span><span className="font-mono">{data.row_count?.toLocaleString() ?? "—"}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground/50">Status</span><span className={`font-medium ${data.status === "completed" ? "text-emerald-400" : "text-muted-foreground"}`}>{data.status || "—"}</span></div>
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
  const colorClass = TYPE_COLORS[context.type] || TYPE_COLORS.model_card;
  const Details = DETAILS_MAP[context.type];

  return (
    <div className="mx-3 mb-2 rounded-xl border border-border/20 bg-gradient-to-r from-muted/10 to-transparent p-3">
      <div className="flex items-center gap-2 mb-2">
        <div className={`flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br ring-1 ${colorClass}`}>
          <Icon className="h-3 w-3" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-semibold text-foreground truncate">{context.label}</p>
          <p className="text-[9px] text-muted-foreground/40 capitalize">{context.type.replace("_", " ")}</p>
        </div>
      </div>
      {Details && <Details data={context.data} />}
    </div>
  );
}
