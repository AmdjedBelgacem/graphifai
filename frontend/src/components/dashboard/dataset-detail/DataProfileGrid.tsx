"use client";

import { memo } from "react";
import { ColumnProfileCard } from "./ColumnProfileCard";
import { Card, CardContent } from "@/components/ui/card";
import { Grid3X3 } from "lucide-react";

interface ColumnProfile {
  name: string;
  dtype?: string;
  kind?: "numeric" | "boolean" | "datetime" | "categorical" | "text" | "empty";
  null_count?: number;
  null_pct?: number;
  unique_count?: number;
  unique_pct?: number;
  top_values?: Array<{ value: string; count: number; pct: number }> | Record<string, number>;
  mean?: number;
  std?: number;
  min?: number;
  max?: number;
}

interface DataProfileGridProps {
  profile: Record<string, unknown> | null;
  totalRows: number;
}

function extractColumns(profile: Record<string, unknown> | null): ColumnProfile[] {
  if (!profile) return [];

  const columnsRaw = profile.columns;
  if (Array.isArray(columnsRaw)) {
    return columnsRaw as ColumnProfile[];
  }

  if (typeof columnsRaw === "object" && columnsRaw !== null) {
    return Object.entries(columnsRaw).map(([name, data]) => ({
      name,
      ...(typeof data === "object" && data !== null ? data : {}),
    })) as ColumnProfile[];
  }

  return [];
}

export const DataProfileGrid = memo(function DataProfileGrid({
  profile,
  totalRows,
}: DataProfileGridProps) {
  const columns = extractColumns(profile);

  if (columns.length === 0) {
    return (
      <Card className="border-border/40 bg-card/60">
        <CardContent className="py-10 text-center">
          <Grid3X3 className="h-8 w-8 mx-auto text-muted-foreground/20 mb-2" />
          <p className="text-[12px] text-muted-foreground/60">
            Column profiles will appear after analysis completes.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-medium text-muted-foreground">
          {columns.length} column{columns.length !== 1 ? "s" : ""} profiled
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {columns.map((col, i) => (
          <ColumnProfileCard
            key={col.name}
            column={col}
            totalRows={totalRows}
            index={i}
          />
        ))}
      </div>
    </div>
  );
});
