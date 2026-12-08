"use client";

import { memo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn, humanizeColumnName } from "@/lib/utils";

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
  /** Height of the scrolling area (the header row stays put). */
  maxHeight?: string;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return Number.isInteger(value) ? value.toLocaleString() : value.toFixed(2);
  if (typeof value === "boolean") return value ? "True" : "False";
  return String(value);
}

const isImage = (v: unknown): v is string =>
  typeof v === "string" && v.length > 100 && /^(iVBORw0KGgo|\/9j\/|data:image\/)/.test(v);

/** Rows of a dataset in one hairline-ringed box, sticky header, pager underneath. */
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
  maxHeight = "min(60dvh, 640px)",
}: DataPreviewTableProps) {
  const shown = displayedRows ?? rows.length;
  const total = totalRows ?? shown;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const paged = total > pageSize && onPageChange;

  return (
    <div className={cn("min-w-0 overflow-hidden rounded-[12px] bg-card ring-1 ring-separator", className)}>
      <div className="overflow-auto" style={{ maxHeight }}>
        <table className="min-w-full border-collapse text-callout" style={{ width: "max-content" }}>
          <thead className="sticky top-0 z-10">
            <tr>
              <th className="sticky left-0 z-10 w-12 bg-background px-3 py-2 text-right text-subhead font-medium text-muted-foreground shadow-[inset_0_-0.5px_0_var(--separator),inset_-0.5px_0_0_var(--separator)]">
                #
              </th>
              {columns.map((col) => (
                <th
                  key={col}
                  scope="col"
                  className="whitespace-nowrap bg-background px-3 py-2 text-left text-subhead font-medium text-muted-foreground shadow-[inset_0_-0.5px_0_var(--separator)]"
                >
                  {humanizeColumnName(col)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="py-10 text-center text-callout text-muted-foreground">
                  No rows to show
                </td>
              </tr>
            ) : (
              rows.map((row, i) => (
                <tr key={i} className="hover:bg-fill/60">
                  <td className="sticky left-0 bg-card px-3 py-1.5 text-right text-subhead tabular-nums text-muted-foreground shadow-[inset_0_-0.5px_0_var(--separator),inset_-0.5px_0_0_var(--separator)]">
                    {(start + i).toLocaleString()}
                  </td>
                  {columns.map((col) => {
                    const val = row[col];
                    return (
                      <td
                        key={col}
                        className={cn(
                          "max-w-[22rem] truncate whitespace-nowrap px-3 py-1.5 shadow-[inset_0_-0.5px_0_var(--separator)]",
                          typeof val === "number" ? "text-right tabular-nums" : "",
                          val == null || val === "" ? "text-muted-foreground" : "text-foreground"
                        )}
                        title={typeof val === "string" && !isImage(val) ? val : undefined}
                      >
                        {isImage(val) ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={val.startsWith("data:") ? val : `data:image/${val.startsWith("/9j/") ? "jpeg" : "png"};base64,${val}`}
                            alt={`${col} thumbnail`}
                            className="h-8 w-8 rounded-[6px] object-cover"
                          />
                        ) : (
                          formatCell(val)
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
      <div className="flex items-center justify-between gap-3 px-3 py-2 text-subhead text-muted-foreground hairline-t">
        <span className="tabular-nums">
          {paged ? `${start.toLocaleString()}–${end.toLocaleString()} of ${total.toLocaleString()} rows` : `${shown.toLocaleString()} of ${total.toLocaleString()} rows`}
        </span>
        {paged && (
          <div className="flex items-center gap-1">
            <button
              onClick={() => onPageChange!(page - 1)}
              disabled={page <= 1}
              className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-fill disabled:pointer-events-none disabled:opacity-30"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[4.5rem] text-center tabular-nums">
              {page} of {totalPages}
            </span>
            <button
              onClick={() => onPageChange!(page + 1)}
              disabled={page >= totalPages}
              className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-fill disabled:pointer-events-none disabled:opacity-30"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
