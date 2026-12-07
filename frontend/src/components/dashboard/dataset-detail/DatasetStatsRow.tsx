"use client";

import { memo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { QualityRing, getQualityLabel } from "./QualityRing";
import { cn, formatBytes } from "@/lib/utils";
import { BarChart3, Grid3X3, HardDrive, Rows3 } from "lucide-react";

interface DatasetStatsRowProps {
  rowCount: number | null;
  columnCount: number | null;
  qualityScore: number;
  fileSizeBytes: number;
}

function formatRowDisplay(n: number | null): string {
  if (!n) return "—";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
  return n.toLocaleString();
}

function StatCard({
  label,
  value,
  icon: Icon,
  iconColor,
  delay,
  children,
}: {
  label: string;
  value: string;
  icon: React.ElementType;
  iconColor?: string;
  delay: number;
  children?: React.ReactNode;
}) {
  return (
    <Card
      className="border-border/40 bg-card/60 overflow-hidden animate-fade-in-up"
      style={{ animationDelay: `${delay}ms` }}
    >
      <CardContent className="p-3 sm:p-4">
        {children ?? (
          <div className="flex items-start justify-between">
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {label}
              </p>
              <p className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                {value}
              </p>
            </div>
            <div className={cn("mt-1", iconColor ?? "text-muted-foreground/30")}>
              <Icon className="h-4 w-4" />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export const DatasetStatsRow = memo(function DatasetStatsRow({
  rowCount,
  columnCount,
  qualityScore,
  fileSizeBytes,
}: DatasetStatsRowProps) {
  return (
    <div className="dataset-stats-grid">
      <StatCard label="Rows" value={formatRowDisplay(rowCount)} icon={Rows3} delay={50}>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-500/10">
            <Rows3 className="h-5 w-5 text-blue-500" />
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Rows</p>
            <p className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {formatRowDisplay(rowCount)}
            </p>
          </div>
        </div>
      </StatCard>

      <StatCard label="Columns" value={String(columnCount ?? "—")} icon={Grid3X3} delay={100}>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-500/10">
            <Grid3X3 className="h-5 w-5 text-violet-500" />
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Columns</p>
            <p className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {columnCount ?? "—"}
            </p>
          </div>
        </div>
      </StatCard>

      <Card
        className="border-border/40 bg-card/60 overflow-hidden animate-fade-in-up"
        style={{ animationDelay: "150ms" }}
      >
        <CardContent className="p-3 sm:p-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Quality
              </p>
              <p className="text-sm font-semibold text-foreground">
                {getQualityLabel(qualityScore)}
              </p>
            </div>
            <QualityRing score={qualityScore} size={64} strokeWidth={5} />
          </div>
        </CardContent>
      </Card>

      <StatCard label="Size" value={formatBytes(fileSizeBytes)} icon={HardDrive} delay={200}>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/10">
            <HardDrive className="h-5 w-5 text-amber-500" />
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Size</p>
            <p className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {formatBytes(fileSizeBytes)}
            </p>
          </div>
        </div>
      </StatCard>
    </div>
  );
});
