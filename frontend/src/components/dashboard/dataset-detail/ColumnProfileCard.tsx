"use client";

import { memo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn, humanizeColumnName } from "@/lib/utils";
import { Hash, Type, Calendar, ToggleLeft, BarChart3 } from "lucide-react";

interface ColumnProfile {
  name: string;
  dtype?: string;
  kind?: "numeric" | "boolean" | "datetime" | "categorical" | "text" | "empty";
  missing_count?: number;
  missing_pct?: number;
  constant?: boolean;
  median?: number | null;
  true_pct?: number | null;
  min_date?: string | null;
  max_date?: string | null;
  frequency?: string | null;
  avg_words?: number | null;
  infinite_count?: number;
  outlier_count?: number;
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

interface ColumnProfileCardProps {
  column: ColumnProfile;
  totalRows: number;
  index: number;
}

function getTypeIcon(dtype: string | undefined): React.ElementType {
  if (!dtype) return Hash;
  const d = dtype.toLowerCase();
  if (d.includes("int") || d.includes("float") || d.includes("number") || d.includes("numeric")) return BarChart3;
  if (d.includes("bool")) return ToggleLeft;
  if (d.includes("date") || d.includes("time")) return Calendar;
  return Type;
}

function getTypeColor(dtype: string | undefined): string {
  if (!dtype) return "text-muted-foreground bg-muted/50";
  const d = dtype.toLowerCase();
  if (d.includes("int") || d.includes("float") || d.includes("number")) return "text-blue-500 bg-blue-500/10";
  if (d.includes("bool")) return "text-amber-500 bg-amber-500/10";
  if (d.includes("date") || d.includes("time")) return "text-violet-500 bg-violet-500/10";
  if (d.includes("object") || d.includes("str") || d.includes("category")) return "text-emerald-500 bg-emerald-500/10";
  return "text-muted-foreground bg-muted/50";
}

function getBarSegments(
  topValues: Array<{ value: string; count: number; pct: number }> | Record<string, number> | undefined,
  totalRows: number,
): Array<{ label: string; pct: number; color: string }> {
  if (!topValues) return [];

  // One series (value shares): one colour; bar length carries the value.
  const colors = ["bg-[var(--viz-series-1)]"];

  let entries: Array<{ label: string; pct: number }>;

  if (Array.isArray(topValues)) {
    entries = topValues.slice(0, 5).map((t) => ({
      label: String(t.value),
      pct: t.pct ?? (totalRows > 0 ? (t.count / totalRows) * 100 : 0),
    }));
  } else {
    entries = Object.entries(topValues)
      .slice(0, 5)
      .map(([value, count]) => ({
        label: value,
        pct: totalRows > 0 ? (count / totalRows) * 100 : 0,
      }));
  }

  return entries.map((e, i) => ({ ...e, color: colors[i % colors.length] }));
}

function MiniBar({ segments }: { segments: Array<{ label: string; pct: number; color: string }> }) {
  if (segments.length === 0) return null;

  return (
    <div className="mt-2 space-y-1">
      {segments.slice(0, 3).map((seg, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <div className="flex-1 h-1.5 rounded-full bg-muted/50 overflow-hidden">
            <div
              className={cn("h-full rounded-full transition-all duration-500", seg.color)}
              style={{ width: `${Math.max(seg.pct, 2)}%` }}
            />
          </div>
          <span className="text-[8px] font-mono text-muted-foreground/60 w-8 text-right shrink-0">
            {seg.pct.toFixed(0)}%
          </span>
        </div>
      ))}
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  numeric: "number", boolean: "true/false", datetime: "date", categorical: "category", text: "free text", empty: "empty",
};

const FREQUENCY: Record<string, string> = {
  D: "daily", B: "business days", W: "weekly", M: "monthly", MS: "monthly", ME: "monthly",
  Q: "quarterly", QS: "quarterly", QE: "quarterly", A: "yearly", AS: "yearly", Y: "yearly", YS: "yearly", YE: "yearly",
  h: "hourly", H: "hourly", min: "every minute", T: "every minute",
};

function fmt(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return "—";
  return Math.abs(v) >= 1e6 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(2) : Number(v.toPrecision(4)).toLocaleString();
}

function kindFacts(c: ColumnProfile): string | null {
  if (c.constant) return "Same value in every row";
  switch (c.kind) {
    case "numeric":
      return `median ${fmt(c.median)} · range ${fmt(c.min)} – ${fmt(c.max)}${c.outlier_count ? ` · ${c.outlier_count} outliers` : ""}${c.infinite_count ? ` · ${c.infinite_count} infinite` : ""}`;
    case "boolean":
      return c.true_pct != null ? `${c.true_pct}% true` : null;
    case "datetime":
      return c.min_date && c.max_date ? `${c.min_date.slice(0, 10)} → ${c.max_date.slice(0, 10)}${c.frequency ? ` · ${FREQUENCY[c.frequency.replace(/^\d+/, "").split("-")[0]] ?? c.frequency}` : ""}` : null;
    case "text":
      return c.avg_words != null ? `~${Math.round(c.avg_words)} words per entry` : null;
    default:
      return null;
  }
}

export const ColumnProfileCard = memo(function ColumnProfileCard({
  column,
  totalRows,
  index,
}: ColumnProfileCardProps) {
  const typeKey = column.kind === "boolean" ? "bool" : column.kind === "datetime" ? "date" : column.kind === "numeric" ? "number" : column.dtype;
  const Icon = getTypeIcon(typeKey);
  const typeColor = getTypeColor(typeKey);
  const segments = column.kind === "numeric" || column.kind === "datetime" ? [] : getBarSegments(column.top_values, totalRows);
  const missingCount = column.missing_count ?? column.null_count;
  const missingPct = column.missing_pct ?? column.null_pct ?? (totalRows > 0 && missingCount ? (missingCount / totalRows) * 100 : 0);
  const facts = kindFacts(column);
  const hasMissing = missingPct > 0;

  return (
    <Card
      className="border-border/30 bg-card/40 hover:bg-card/70 hover:border-border/50 transition-smooth overflow-hidden animate-fade-in-up"
      style={{ animationDelay: `${60 + index * 30}ms` }}
    >
      <CardContent className="p-3">
        <div className="flex items-start justify-between mb-1.5">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className={cn("inline-flex h-5 w-5 shrink-0 items-center justify-center rounded", typeColor)}>
              <Icon className="h-3 w-3" />
            </span>
            <div className="min-w-0 flex-1">
              <span className="text-[12px] font-semibold text-foreground truncate block leading-tight">
                {humanizeColumnName(column.name)}
              </span>
              <span className="text-[8px] text-muted-foreground/40 font-mono block truncate leading-tight">
                {column.name}
              </span>
            </div>
          </div>
          <span className="text-[9px] text-muted-foreground/60 shrink-0 ml-1">
            {(column.kind && KIND_LABEL[column.kind]) ?? column.dtype ?? "—"}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
          {hasMissing ? (
            <span className="inline-flex items-center gap-0.5 text-rose-400">
              <span className="h-1 w-1 rounded-full bg-rose-400" />
              {missingPct.toFixed(1)}% missing
            </span>
          ) : (
            <span className="text-emerald-500/70">Complete</span>
          )}
          {column.unique_count != null && (
            <span>
              {column.unique_count.toLocaleString()} unique
            </span>
          )}
        </div>

        {facts && <p className="mt-1 text-[10px] text-muted-foreground truncate" title={facts}>{facts}</p>}
        <MiniBar segments={segments} />
      </CardContent>
    </Card>
  );
});
