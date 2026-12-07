"use client";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn, humanizeColumnName } from "@/lib/utils";
import { Download, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { memo } from "react";

interface DataPreviewTableProps {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  totalRows?: number;
  displayedRows?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  onPageChange?: (page: number) => void;
  className?: string;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") {
    if (Number.isInteger(value)) return value.toLocaleString();
    return value.toFixed(2);
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function isChurnColumn(col: string): boolean {
  return col.toLowerCase().includes("churn");
}

function isMonetaryColumn(col: string): boolean {
  const name = col.toLowerCase();
  return name.includes("charge") || name.includes("revenue") || name.includes("price") || name.includes("cost") || name.includes("amount");
}

export const DataPreviewTable = memo(function DataPreviewTable({
  columns,
  rows,
  totalRows,
  displayedRows,
  page = 1,
  pageSize = 50,
  totalPages = 1,
  onPageChange,
  className,
}: DataPreviewTableProps) {
  const shown = displayedRows ?? rows.length;
  const total = totalRows ?? shown;
  const startRow = (page - 1) * pageSize + 1;
  const endRow = Math.min(page * pageSize, total);
  const hasPagination = total > pageSize;

  return (
    <Card className={cn("border-0 rounded-none bg-transparent flex flex-col min-h-0 min-w-0 flex-1", className)}>
      <div className="overflow-auto min-h-0 min-w-0 flex-1">
        <table className="min-w-full text-[12px]" role="table" style={{ width: "max-content" }}>
          <thead>
            <tr className="border-b border-border/30">
              {columns.map((col) => (
                <th
                  key={col}
                  className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground whitespace-nowrap"
                  scope="col"
                >
                  {humanizeColumnName(col)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-8 text-center text-[11px] text-muted-foreground">
                  No rows to display
                </td>
              </tr>
            ) : (
              rows.map((row, i) => (
                <tr
                  key={i}
                  className="border-b border-border/20 last:border-b-0 hover:bg-white/[0.02] transition-colors"
                >
                  {columns.map((col) => {
                    const val = row[col];
                    const display = formatCell(val);
                    const isChurn = isChurnColumn(col) && typeof val === "boolean";
                    const isMoney = isMonetaryColumn(col) && typeof val === "number";

                    return (
                      <td key={col} className="px-3 py-1.5 whitespace-nowrap text-foreground">
                        {isChurn ? (
                          <span className="flex items-center gap-1">
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                val ? "bg-red-400" : "bg-emerald-400",
                              )}
                              aria-hidden="true"
                            />
                            {val ? "Yes" : "No"}
                          </span>
                        ) : isMoney ? (
                          <span>${val.toFixed(2)}</span>
                        ) : (
                          <span className={cn(typeof val === "number" && "font-mono")}>
                            {display}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Footer: info + pagination */}
      <div className="flex items-center justify-between border-t border-border/30 px-3 py-2 shrink-0">
        <span className="text-[11px] text-muted-foreground">
          {hasPagination
            ? `Showing ${startRow.toLocaleString()}-${endRow.toLocaleString()} of ${total.toLocaleString()} rows`
            : `Showing ${shown.toLocaleString()} of ${total.toLocaleString()} rows`
          }
        </span>

        <div className="flex items-center gap-2">
          {hasPagination && onPageChange && (
            <>
              <button
                onClick={() => onPageChange(1)}
                disabled={page <= 1}
                className="inline-flex items-center justify-center h-6 w-6 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:pointer-events-none transition-colors"
                aria-label="First page"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => onPageChange(page - 1)}
                disabled={page <= 1}
                className="inline-flex items-center justify-center h-6 w-6 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:pointer-events-none transition-colors"
                aria-label="Previous page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="text-[10px] text-muted-foreground tabular-nums min-w-[60px] text-center">
                {page} / {totalPages}
              </span>
              <button
                onClick={() => onPageChange(page + 1)}
                disabled={page >= totalPages}
                className="inline-flex items-center justify-center h-6 w-6 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:pointer-events-none transition-colors"
                aria-label="Next page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => onPageChange(totalPages)}
                disabled={page >= totalPages}
                className="inline-flex items-center justify-center h-6 w-6 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:pointer-events-none transition-colors"
                aria-label="Last page"
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded"
            aria-label="Download dataset"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </Card>
  );
});
