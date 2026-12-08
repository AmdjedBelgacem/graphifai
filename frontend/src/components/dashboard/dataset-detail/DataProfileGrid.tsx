"use client";

import { memo } from "react";
import { BarChart3, Calendar, Hash, ToggleLeft, Type, AlignLeft, CircleSlash, Image as ImageIcon, type LucideIcon } from "lucide-react";
import { humanizeColumnName } from "@/lib/utils";
import { Group, Table, Th, Td, InlineBar, EmptyState } from "@/components/workbench";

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
  top_values?: Array<{ value: string; count: number; pct: number }> | Record<string, number>;
  min?: number;
  max?: number;
}

const KIND: Record<string, { label: string; icon: LucideIcon }> = {
  numeric: { label: "Number", icon: BarChart3 },
  boolean: { label: "True / false", icon: ToggleLeft },
  datetime: { label: "Date", icon: Calendar },
  categorical: { label: "Category", icon: Type },
  text: { label: "Free text", icon: AlignLeft },
  empty: { label: "Empty", icon: CircleSlash },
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

function topValues(c: ColumnProfile, totalRows: number): string | null {
  const tv = c.top_values;
  if (!tv) return null;
  const entries = Array.isArray(tv)
    ? tv.slice(0, 3).map((t) => [String(t.value), t.pct ?? (totalRows ? (t.count / totalRows) * 100 : 0)] as const)
    : Object.entries(tv).slice(0, 3).map(([v, n]) => [v, totalRows ? (n / totalRows) * 100 : 0] as const);
  return entries.length ? entries.map(([v, p]) => `${v} ${p.toFixed(0)}%`).join(" · ") : null;
}

function details(c: ColumnProfile, totalRows: number): string | null {
  if (c.constant) return "Same value in every row";
  switch (c.kind) {
    case "numeric":
      return `median ${fmt(c.median)} · ${fmt(c.min)} to ${fmt(c.max)}${c.outlier_count ? ` · ${c.outlier_count} outliers` : ""}${c.infinite_count ? ` · ${c.infinite_count} infinite` : ""}`;
    case "boolean":
      return c.true_pct != null ? `${c.true_pct}% true` : null;
    case "datetime":
      return c.min_date && c.max_date
        ? `${c.min_date.slice(0, 10)} → ${c.max_date.slice(0, 10)}${c.frequency ? ` · ${FREQUENCY[c.frequency.replace(/^\d+/, "").split("-")[0]] ?? c.frequency}` : ""}`
        : null;
    case "text":
      return c.avg_words != null ? `about ${Math.round(c.avg_words)} words each` : null;
    default:
      return topValues(c, totalRows);
  }
}

function extractColumns(profile: Record<string, unknown> | null): ColumnProfile[] {
  const raw = profile?.columns;
  if (Array.isArray(raw)) return raw as ColumnProfile[];
  if (raw && typeof raw === "object")
    return Object.entries(raw).map(([name, d]) => ({ name, ...(d && typeof d === "object" ? d : {}) })) as ColumnProfile[];
  return [];
}

/** Every column in one table: type, how complete it is, how many values, and what it holds. */
export const DataProfileGrid = memo(function DataProfileGrid({
  profile,
  totalRows,
}: {
  profile: Record<string, unknown> | null;
  totalRows: number;
}) {
  const columns = extractColumns(profile);
  if (columns.length === 0) {
    return (
      <Group>
        <EmptyState icon={Hash} title="No column profile yet" description="It appears when the analysis finishes." />
      </Group>
    );
  }
  return (
    <Group>
      <Table>
        <thead>
          <tr>
            <Th>Column</Th>
            <Th>Type</Th>
            <Th className="w-40">Filled</Th>
            <Th align="right">Distinct</Th>
            <Th>What it holds</Th>
          </tr>
        </thead>
        <tbody>
          {columns.map((c) => {
            const k = KIND[c.kind ?? ""] ?? (c.name === "image" ? { label: "Image", icon: ImageIcon } : { label: c.dtype ?? "—", icon: Hash });
            const missN = c.missing_count ?? c.null_count;
            const missPct = c.missing_pct ?? c.null_pct ?? (totalRows && missN ? (missN / totalRows) * 100 : 0);
            const filled = Math.max(0, 100 - missPct);
            const d = details(c, totalRows);
            return (
              <tr key={c.name}>
                <Td>
                  <span className="block font-medium">{humanizeColumnName(c.name)}</span>
                  {humanizeColumnName(c.name) !== c.name && <span className="block font-mono text-subhead text-muted-foreground">{c.name}</span>}
                </Td>
                <Td>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
                    <k.icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {k.label}
                  </span>
                </Td>
                <Td>
                  <span className="flex items-center gap-2">
                    <InlineBar value={filled / 100} className="w-20" tone={filled < 100 ? "muted" : "primary"} />
                    <span className={missPct > 0 ? "tabular-nums text-warning" : "tabular-nums text-muted-foreground"}>
                      {missPct > 0 ? `${missPct.toFixed(1)}% gaps` : "100%"}
                    </span>
                  </span>
                </Td>
                <Td align="right">{c.unique_count != null ? c.unique_count.toLocaleString() : "—"}</Td>
                <Td className="max-w-[26rem]">
                  <span className="block truncate text-muted-foreground" title={d ?? undefined}>
                    {d ?? "—"}
                  </span>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </Group>
  );
});
