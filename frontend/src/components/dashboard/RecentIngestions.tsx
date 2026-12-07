"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/utils";
import { FileText, Braces, Diamond, AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { memo } from "react";

interface IngestionRow {
  id: string;
  filename: string;
  status: "completed" | "processing" | "schema_alert" | "failed";
  sizeBytes: number;
  timestamp: string;
  format: "csv" | "json" | "parquet" | "avro";
}

interface RecentIngestionsProps {
  ingestions?: IngestionRow[];
  viewAllHref?: string;
  className?: string;
}

const formatIcons: Record<string, typeof FileText> = {
  csv: FileText,
  json: Braces,
  parquet: Diamond,
  avro: Diamond,
};

const formatIconColors: Record<string, string> = {
  csv: "text-sky-400",
  json: "text-amber-400",
  parquet: "text-emerald-400",
  avro: "text-emerald-400",
};

const statusConfig: Record<string, { label: string; color: string; variant: "default" | "secondary" | "destructive" | "outline"; dotColor: string }> = {
  completed: {
    label: "Completed",
    color: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
    variant: "outline",
    dotColor: "bg-emerald-400",
  },
  processing: {
    label: "Processing",
    color: "border-sky-500/30 bg-sky-500/10 text-sky-400",
    variant: "outline",
    dotColor: "bg-sky-400",
  },
  schema_alert: {
    label: "Schema Alert",
    color: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    variant: "outline",
    dotColor: "bg-amber-400",
  },
  failed: {
    label: "Failed",
    color: "border-red-500/30 bg-red-500/10 text-red-400",
    variant: "outline",
    dotColor: "bg-red-400",
  },
};

function formatTimestamp(ts: string): string {
  const d = new Date(ts);
  const day = d.getDate();
  const month = d.toLocaleString("en-US", { month: "short" });
  const hours = d.getHours().toString().padStart(2, "0");
  const minutes = d.getMinutes().toString().padStart(2, "0");
  return `${day} ${month},\n${hours}:${minutes}`;
}

const IngestionRowItem = memo(function IngestionRowItem({ row }: { row: IngestionRow }) {
  const Icon = formatIcons[row.format] ?? FileText;
  const iconColor = formatIconColors[row.format] ?? "text-muted-foreground";
  const status = statusConfig[row.status] ?? statusConfig.processing;
  const tsParts = formatTimestamp(row.timestamp).split("\n");

  return (
    <div className="flex items-center gap-4 px-5 py-4 border-b border-border/30 last:border-b-0 hover:bg-white/[0.02] transition-colors">
      <div className="shrink-0">
        <Icon className={cn("h-5 w-5", iconColor)} aria-hidden="true" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-medium text-foreground truncate">{row.filename}</p>
      </div>
      <div className="shrink-0">
        <Badge
          variant="outline"
          className={cn(
            "text-[10px] font-bold uppercase tracking-wider px-2.5 py-0 h-5 rounded-md",
            status.color,
          )}
        >
          {row.status === "schema_alert" ? (
            <span className="flex items-center gap-1">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {status.label}
            </span>
          ) : (
            <span className="flex items-center gap-1">
              <span className={cn("h-1.5 w-1.5 rounded-full", status.dotColor)} aria-hidden="true" />
              {status.label}
            </span>
          )}
        </Badge>
      </div>
      <div className="shrink-0 w-16 text-right">
        <p className="text-[13px] text-muted-foreground">{formatBytes(row.sizeBytes)}</p>
      </div>
      <div className="shrink-0 w-20 text-right">
        <p className="text-[12px] text-muted-foreground leading-snug">
          {tsParts[0]}
          <br />
          {tsParts[1]}
        </p>
      </div>
    </div>
  );
});

export const RecentIngestions = memo(function RecentIngestions({
  ingestions = [],
  viewAllHref = "#",
  className,
}: RecentIngestionsProps) {
  return (
    <Card className={cn("border-border/60 bg-card/80", className)}>
      <CardContent className="p-0">
        <div className="flex items-center justify-between border-b border-border/30 px-5 py-4">
          <h3 className="text-[15px] font-semibold text-foreground">Recent Ingestions</h3>
          <a
            href={viewAllHref}
            className="text-[11px] font-bold uppercase tracking-wider text-primary hover:text-primary/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded"
          >
            View All
          </a>
        </div>

        <div className="hidden md:grid grid-cols-[1fr_auto_auto_auto] gap-4 px-5 py-2.5 border-b border-border/30 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span>Filename</span>
          <span className="w-28 text-center">Status</span>
          <span className="w-16 text-right">Size</span>
          <span className="w-20 text-right">Timestamp</span>
        </div>

        <div>
          {ingestions.length === 0 ? (
            <div className="px-5 py-10 text-center text-[13px] text-muted-foreground">
              No recent ingestions
            </div>
          ) : (
            ingestions.map((row) => (
              <IngestionRowItem key={row.id} row={row} />
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
});

export type { IngestionRow };
