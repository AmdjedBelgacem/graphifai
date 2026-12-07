"use client";

import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, Loader2, ScanSearch } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { AXIS, GRID, REFERENCE, SERIES, TOOLTIP, fmtNumber } from "./DatasetCharts";
import { downloadFromApi } from "./download";

/* Shape written by backend/app/services/segments.py (find_anomalies) */
type Reason =
  | { kind: "extreme"; column: string; value: number; typical_low: number; typical_high: number }
  | { kind: "rare"; column: string; value: string; share: number }
  | { kind: "missing"; column: string; missing_rate: number }
  | { kind: "combination"; column: null };

interface AnomalyReport {
  rule: string;
  threshold: number;
  flagged: number;
  flagged_pct: number;
  histogram: { start: number; end: number; count: number }[];
  top: { row: number; score: number; reasons: Reason[]; values: Record<string, string | null> }[];
  shown_columns: string[];
  columns_used: string[];
  left_out: Record<string, string>;
  rows_total: number;
  rows_fitted: number;
  sampled: boolean;
}

const SHARES = [
  { value: "", label: "Automatic cut-off" },
  { value: "0.005", label: "Top 0.5%" },
  { value: "0.01", label: "Top 1%" },
  { value: "0.02", label: "Top 2%" },
  { value: "0.05", label: "Top 5%" },
  { value: "0.1", label: "Top 10%" },
];

function reasonText(r: Reason): string {
  switch (r.kind) {
    case "extreme":
      return `${r.column} = ${fmtNumber(r.value)} (most rows ${fmtNumber(r.typical_low)}–${fmtNumber(r.typical_high)})`;
    case "rare":
      return `${r.column} = ${r.value} (${(r.share * 100).toFixed(2)}% of rows)`;
    case "missing":
      return `${r.column} is missing (only ${(r.missing_rate * 100).toFixed(1)}% of rows are)`;
    default:
      return "Unusual mix of values; none is extreme on its own";
  }
}

export function AnomaliesPanel({ slug, datasetId, datasetName }: { slug: string; datasetId: string; datasetName?: string }) {
  const [share, setShare] = useState("");
  const [run, setRun] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const query = share ? `?share=${share}` : "";
  const { data, isFetching, error } = useQuery({
    queryKey: ["anomalies", datasetId, share],
    queryFn: () => apiClient.get<AnomalyReport>(`/workspaces/${slug}/datasets/${datasetId}/anomalies${query}`),
    enabled: run,
    staleTime: 10 * 60_000,
  });

  const download = async () => {
    setDownloading(true);
    try {
      await downloadFromApi(`/workspaces/${slug}/datasets/${datasetId}/anomalies/export${query}`,
        `${datasetName ?? "dataset"}_anomalies.csv`);
    } catch (e) {
      toast.error("Download failed", { description: (e as Error).message });
    } finally {
      setDownloading(false);
    }
  };

  const hist = (data?.histogram ?? []).map((b) => ({ ...b, mid: (b.start + b.end) / 2 }));

  return (
    <div className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ScanSearch className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <label htmlFor="anom-share" className="text-[12px] font-medium">Flag</label>
        <select id="anom-share" value={share} onChange={(e) => { setShare(e.target.value); setRun(true); }}
          className="h-8 rounded-md border border-border bg-background px-2 text-[12px]">
          {SHARES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        {!run && (
          <button onClick={() => setRun(true)} className="h-8 rounded-md border border-border px-3 text-[12px] font-medium hover:bg-muted">
            Find unusual rows
          </button>
        )}
        {data && (
          <button onClick={download} disabled={downloading}
            className="h-8 rounded-md border border-border px-3 text-[12px] font-medium hover:bg-muted inline-flex items-center gap-1.5">
            {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            All rows with scores (CSV)
          </button>
        )}
        {isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>

      {!run && (
        <p className="text-[11px] text-muted-foreground max-w-2xl">
          Scores how unusual each row is (isolation forest: rows that are quick to separate from the rest score
          high) and says which values make the top rows stand out. This analyses this file only.
        </p>
      )}
      {error && <p className="text-[11px] text-destructive">{(error as Error).message}</p>}

      {data && (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px]">
            <span><span className="text-muted-foreground">Flagged:</span> <span className="font-medium">{data.flagged.toLocaleString()}</span> of {data.rows_total.toLocaleString()} rows ({data.flagged_pct}%)</span>
            <span><span className="text-muted-foreground">Rule:</span> {data.rule}</span>
            {data.sampled && <span className="text-muted-foreground">Fitted on {data.rows_fitted.toLocaleString()} rows, scored on all.</span>}
          </div>

          <div className="rounded-lg border border-border/30 bg-muted/10 p-3">
            <p className="text-[11px] font-semibold">How unusual the rows are</p>
            <p className="text-[10px] text-muted-foreground mb-1">Rows per score. Dashed line: the cut-off; rows to its right are flagged.</p>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={hist} margin={{ top: 8, right: 12, bottom: 4, left: -12 }} barCategoryGap={1}>
                <CartesianGrid stroke={GRID} strokeOpacity={0.4} vertical={false} />
                <XAxis dataKey="mid" type="number" domain={["dataMin", "dataMax"]} tick={AXIS} tickFormatter={(v) => fmtNumber(v, 2)} />
                <YAxis tick={AXIS} allowDecimals={false} />
                <Tooltip {...TOOLTIP} formatter={(v: number) => [v.toLocaleString(), "Rows"]}
                  labelFormatter={(_l, p) => p?.[0] ? `Score ${fmtNumber(p[0].payload.start, 3)}–${fmtNumber(p[0].payload.end, 3)}` : ""} />
                <Bar dataKey="count" fill={SERIES} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                <ReferenceLine x={data.threshold} stroke={REFERENCE} strokeDasharray="4 4" />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="rounded-lg border border-border/30 bg-muted/10 p-3 overflow-x-auto">
            <p className="text-[11px] font-semibold mb-1">Most unusual rows{data.top.length < data.flagged ? ` (top ${data.top.length})` : ""}</p>
            {data.top.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">No row passes the cut-off.</p>
            ) : (
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="text-muted-foreground border-b border-border/40">
                    <th className="text-left font-medium py-1 pr-3">Row</th>
                    <th className="text-right font-medium py-1 pr-3">Score</th>
                    <th className="text-left font-medium py-1">Why it stands out</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {data.top.map((r) => (
                    <Fragment key={r.row}>
                      <tr className="cursor-pointer hover:bg-muted/30" onClick={() => setOpen(open === r.row ? null : r.row)}
                        aria-expanded={open === r.row}>
                        <td className="py-1 pr-3 font-mono tabular-nums">{r.row}</td>
                        <td className="py-1 pr-3 text-right font-mono tabular-nums">{r.score.toFixed(3)}</td>
                        <td className="py-1">{r.reasons.map(reasonText).join("; ")}</td>
                      </tr>
                      {open === r.row && (
                        <tr>
                          <td colSpan={3} className="pb-2 pt-0.5">
                            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] text-muted-foreground">
                              {Object.entries(r.values).map(([c, v]) => (
                                <span key={c}><span className="font-medium text-foreground">{c}</span>: {v ?? "—"}</span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
            <p className="text-[10px] text-muted-foreground mt-2">Row numbers count data rows from 1 (the header isn&apos;t counted). Click a row for its values.</p>
          </div>

          <p className="text-[10px] text-muted-foreground">
            Used: {data.columns_used.join(", ")}.
            {Object.keys(data.left_out).length > 0 && ` Left out: ${Object.entries(data.left_out).map(([c, r]) => `${c} (${r})`).join(", ")}.`}
          </p>
        </>
      )}
    </div>
  );
}
