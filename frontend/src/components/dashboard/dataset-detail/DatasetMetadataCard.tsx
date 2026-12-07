"use client";

import { memo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn, formatBytes } from "@/lib/utils";
import { FileText, Database, Columns3, Calendar, ShieldCheck } from "lucide-react";

interface DatasetMetadataCardProps {
  fileFormat: string;
  fileSizeBytes: number;
  columnCount: number | null;
  rowCount: number | null;
  createdAt: string | null;
  status: string;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Row({
  icon: Icon,
  iconColor,
  label,
  value,
  badge,
}: {
  icon: React.ElementType;
  iconColor: string;
  label: string;
  value: string;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5 py-2 border-b border-border/20 last:border-b-0">
      <div className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md", iconColor)}>
        <Icon className="h-3.5 w-3.5" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[10px] text-muted-foreground">{label}</p>
        <p className="text-[12px] font-medium text-foreground truncate">{value}</p>
      </div>
      {badge}
    </div>
  );
}

export const DatasetMetadataCard = memo(function DatasetMetadataCard({
  fileFormat,
  fileSizeBytes,
  columnCount,
  rowCount,
  createdAt,
  status,
}: DatasetMetadataCardProps) {
  return (
    <Card className="border-border/40 bg-card/60 overflow-hidden animate-fade-in-up" style={{ animationDelay: "250ms" }}>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 mb-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-muted/60">
            <FileText className="h-3.5 w-3.5 text-muted-foreground" />
          </div>
          <h3 className="text-[12px] font-bold text-foreground">Dataset Info</h3>
        </div>

        <div className="space-y-0">
          <Row
            icon={Database}
            iconColor="bg-blue-500/10 text-blue-500"
            label="Format"
            value={fileFormat?.toUpperCase() ?? "CSV"}
          />
          <Row
            icon={FileText}
            iconColor="bg-amber-500/10 text-amber-500"
            label="File Size"
            value={formatBytes(fileSizeBytes)}
          />
          <Row
            icon={Columns3}
            iconColor="bg-violet-500/10 text-violet-500"
            label="Dimensions"
            value={`${rowCount?.toLocaleString() ?? "—"} rows × ${columnCount ?? "—"} cols`}
          />
          <Row
            icon={Calendar}
            iconColor="bg-emerald-500/10 text-emerald-500"
            label="Created"
            value={formatDate(createdAt)}
          />
          <Row
            icon={ShieldCheck}
            iconColor={status === "completed" ? "bg-emerald-500/10 text-emerald-500" : "bg-amber-500/10 text-amber-500"}
            label="Status"
            value={status}
            badge={
              <Badge
                variant={status === "completed" ? "success" : status === "failed" ? "destructive" : "warning"}
                className="text-[9px] px-1.5 py-0 h-3.5"
              >
                {status}
              </Badge>
            }
          />
        </div>
      </CardContent>
    </Card>
  );
});
