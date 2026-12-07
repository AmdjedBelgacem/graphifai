"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";
import {
  MoreHorizontal,
  CheckCircle2,
  Clock,
  XCircle,
  Loader2,
} from "lucide-react";
import { ReactNode } from "react";

export interface BatchRow {
  id: string;
  displayId: string;
  timestamp: string;
  modelVersion: string;
  status: "completed" | "processing" | "failed" | "pending";
  throughput: string | null;
  avgLatency: string | null;
  [key: string]: any;
}

interface BatchHistoryTableProps {
  batches: BatchRow[];
  total?: number;
  offset?: number;
  limit?: number;
  filter?: string;
  onFilterChange?: (filter: string) => void;
  onRowClick?: (batch: BatchRow) => void;
  actions?: ReactNode;
  footerActions?: ReactNode[];
  className?: string;
}

const statusConfig: Record<
  string,
  { icon: any; color: string; label: string; dotColor: string }
> = {
  completed: {
    icon: CheckCircle2,
    color: "text-emerald-500",
    label: "Completed",
    dotColor: "bg-emerald-500",
  },
  processing: {
    icon: Clock,
    color: "text-blue-500",
    label: "Processing",
    dotColor: "bg-blue-500",
  },
  failed: {
    icon: XCircle,
    color: "text-red-500",
    label: "Failed",
    dotColor: "bg-red-500",
  },
  pending: {
    icon: Loader2,
    color: "text-yellow-500",
    label: "Pending",
    dotColor: "bg-yellow-500",
  },
};

export function BatchHistoryTable({
  batches,
  total = 0,
  offset = 0,
  limit = 10,
  filter = "all",
  onFilterChange,
  onRowClick,
  actions,
  footerActions = [],
  className,
}: BatchHistoryTableProps) {
  const filters = ["All", "Failed", "Processing"];

  function formatTimestamp(ts: string): string {
    try {
      const d = new Date(ts);
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }) + " \u2022 " + d.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      return ts;
    }
  }

  return (
    <Card className={cn("border border-border/60", className)}>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-base font-semibold">
          Batch Execution History
        </CardTitle>
        <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5">
          {filters.map((f) => (
            <button
              key={f}
              onClick={() => onFilterChange?.(f.toLowerCase())}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                filter === f.toLowerCase()
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              role="tab"
              aria-selected={filter === f.toLowerCase()}
            >
              {f}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full" role="table">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="px-5 py-3 font-medium">ID / Timestamp</th>
                <th className="px-5 py-3 font-medium">Model Version</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium text-right">Throughput</th>
                <th className="px-5 py-3 font-medium text-right">Avg. Latency</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {batches.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-12 text-center text-sm text-muted-foreground"
                  >
                    No batches found.
                  </td>
                </tr>
              )}
              {batches.map((batch) => {
                const sc = statusConfig[batch.status] || statusConfig.pending;
                return (
                  <tr
                    key={batch.id}
                    className={cn(
                      "border-b border-border/50 transition-colors",
                      onRowClick && "cursor-pointer hover:bg-muted/30",
                    )}
                    onClick={() => onRowClick?.(batch)}
                    role="row"
                  >
                    <td className="px-5 py-4">
                      <p className="font-mono text-sm font-semibold">
                        {batch.displayId}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatTimestamp(batch.timestamp)}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <Badge
                        variant="secondary"
                        className="text-[11px] font-mono"
                      >
                        {batch.modelVersion}
                      </Badge>
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex items-center gap-1.5 text-sm">
                        <span
                          className={cn("h-2 w-2 rounded-full", sc.dotColor)}
                        />
                        <span className={cn("font-medium", sc.color)}>
                          {sc.label}
                        </span>
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right text-sm tabular-nums">
                      {batch.throughput ?? "\u2014"}
                    </td>
                    <td className="px-5 py-4 text-right">
                      {batch.avgLatency ? (
                        <span className="text-sm font-medium text-cyan-500 tabular-nums">
                          {batch.avgLatency}
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          \u2014
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={`Actions for batch ${batch.displayId}`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-border px-5 py-3">
          <p className="text-xs text-muted-foreground">
            Showing <span className="font-semibold text-foreground">{offset + 1}-
            {Math.min(offset + limit, total)}</span> of{" "}
            <span className="font-semibold text-foreground">
              {total.toLocaleString()}
            </span>{" "}
            entries
          </p>
          {footerActions.length > 0 && (
            <div className="flex items-center gap-1.5">
              {footerActions.map((action, i) => (
                <span key={i}>{action}</span>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
