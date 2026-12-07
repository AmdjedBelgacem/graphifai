"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, Cell } from "recharts";
import { Download, Loader2, Shapes } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { AXIS, GRID, REFERENCE, SERIES, TOOLTIP, fmtNumber } from "./DatasetCharts";
import { downloadFromApi } from "./download";

/* Shape written by backend/app/services/segments.py (find_segments) */
type Trait =
  | { column: string; kind: "numeric"; segment_mean: number; segment_median: number; overall_mean: number; difference: number }
  | { column: string; kind: "categorical"; value: string; segment_share: number; overall_share: number; difference: number };

interface SegmentReport {
  k: number;
  picked: "silhouette" | "requested";
  silhouette: number | null;
  structure: "clear" | "weak" | "none";
  message: string | null;
  candidates: { k: number; silhouette: number | null }[];
  segments: { segment: number; rows: number; pct: number; traits: Trait[] }[];
  scatter: { x: number; y: number; segment: number }[];
  explained_variance: number[];
  columns_used: string[];
  left_out: Record<string, string>;
  rows_total: number;
  rows_fitted: number;
  sampled: boolean;
}

/** Fixed categorical order: segment n always gets slot n. */
export const segmentColor = (n: number) => `var(--viz-cat-${((n - 1) % 8) + 1})`;

const STRUCTURE: Record<SegmentReport["structure"], string> = {
  clear: "Clear groups",
  weak: "Weak groups",
  none: "No real groups",
};

function traitText(t: Trait): string {
  if (t.kind === "numeric") {
    const sd = t.difference >= 0 ? `+${t.difference.toFixed(1)}` : t.difference.toFixed(1);
    return `${t.column}: average ${fmtNumber(t.segment_mean)} vs ${fmtNumber(t.overall_mean)} overall (${sd} SD)`;
  }
  return `${t.column} = ${t.value}: ${(t.segment_share * 100).toFixed(0)}% of the segment vs ${(t.overall_share * 100).toFixed(0)}% overall`;
}

export function SegmentsPanel({ slug, datasetId, datasetName }: { slug: string; datasetId: string; datasetName?: string }) {
  const [k, setK] = useState<number | null>(null);
  const [run, setRun] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const query = k ? `?k=${k}` : "";
  const { data, isFetching, error } = useQuery({
    queryKey: ["segments", datasetId, k],
    queryFn: () => apiClient.get<SegmentReport>(`/workspaces/${slug}/datasets/${datasetId}/segments${query}`),
    enabled: run,
    staleTime: 10 * 60_000,
  });

  const download = async () => {
    setDownloading(true);
    try {
      await downloadFromApi(`/workspaces/${slug}/datasets/${datasetId}/segments/export${query}`,
        `${datasetName ?? "dataset"}_segments.csv`);
    } catch (e) {
      toast.error("Download failed", { description: (e as Error).message });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Shapes className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <label htmlFor="seg-k" className="text-[12px] font-medium">Groups</label>
        <select id="seg-k" value={k ?? ""} onChange={(e) => { setK(e.target.value ? Number(e.target.value) : null); setRun(true); }}
          className="h-8 rounded-md border border-border bg-background px-2 text-[12px]">
          <option value="">Pick automatically</option>
          {[2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        {!run && (
          <button onClick={() => setRun(true)} className="h-8 rounded-md border border-border px-3 text-[12px] font-medium hover:bg-muted">
            Find segments
          </button>
        )}
        {data && (
          <button onClick={download} disabled={downloading}
            className="h-8 rounded-md border border-border px-3 text-[12px] font-medium hover:bg-muted inline-flex items-center gap-1.5">
            {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Rows with their segment (CSV)
          </button>
        )}
        {isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>

      {!run && (
        <p className="text-[11px] text-muted-foreground max-w-2xl">
          Splits the rows into groups of similar records (k-means on the number and category columns) and shows what
          sets each group apart. The number of groups is picked by how well they separate (silhouette), unless you
          choose one. This analyses this file only; it doesn&apos;t score new files.
        </p>
      )}
      {error && <p className="text-[11px] text-destructive">{(error as Error).message}</p>}

      {data && (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px]">
            <span><span className="text-muted-foreground">Segments:</span> <span className="font-medium">{data.k}</span>
              {data.picked === "silhouette" ? " (best separation)" : " (your choice)"}</span>
            <span><span className="text-muted-foreground">Separation (silhouette):</span> {data.silhouette == null ? "—" : data.silhouette.toFixed(2)} · {STRUCTURE[data.structure]}</span>
            <span><span className="text-muted-foreground">Rows:</span> {data.rows_total.toLocaleString()}{data.sampled ? ` (fitted on ${data.rows_fitted.toLocaleString()})` : ""}</span>
          </div>
          {data.message && (
            <p className="rounded-md border border-border bg-muted/30 px-3 py-2 text-[11px]">{data.message}</p>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-border/30 bg-muted/10 p-3">
              <p className="text-[11px] font-semibold">Map of the rows</p>
              <p className="text-[10px] text-muted-foreground mb-1">
                The two directions that spread the rows most (PCA
                {data.explained_variance.length === 2 ? `, ${Math.round((data.explained_variance[0] + data.explained_variance[1]) * 100)}% of the spread` : ""}).
                Up to 2,000 rows shown.
              </p>
              <ResponsiveContainer width="100%" height={260}>
                <ScatterChart margin={{ top: 8, right: 12, bottom: 4, left: -12 }}>
                  <CartesianGrid stroke={GRID} strokeOpacity={0.4} />
                  <XAxis dataKey="x" type="number" tick={AXIS} tickFormatter={(v) => fmtNumber(v, 2)} name="Direction 1" />
                  <YAxis dataKey="y" type="number" tick={AXIS} tickFormatter={(v) => fmtNumber(v, 2)} name="Direction 2" />
                  <Tooltip {...TOOLTIP} cursor={false}
                    formatter={(v: number, name: string) => [fmtNumber(v, 3), name]}
                    labelFormatter={() => ""} />
                  {data.segments.map((s) => (
                    <Scatter key={s.segment} name={`Segment ${s.segment}`} isAnimationActive={false}
                      data={data.scatter.filter((p) => p.segment === s.segment)} fill={segmentColor(s.segment)}
                      fillOpacity={0.7} shape="circle" />
                  ))}
                </ScatterChart>
              </ResponsiveContainer>
              <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1" aria-label="Legend">
                {data.segments.map((s) => (
                  <span key={s.segment} className="inline-flex items-center gap-1 text-[10px]">
                    <span className="h-2 w-2 rounded-full" style={{ background: segmentColor(s.segment) }} aria-hidden="true" />
                    Segment {s.segment}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-border/30 bg-muted/10 p-3">
              <p className="text-[11px] font-semibold">Separation by number of groups</p>
              <p className="text-[10px] text-muted-foreground mb-1">Silhouette: 1 = tight, distinct groups; near 0 = overlapping. Above 0.5 is clear structure.</p>
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={data.candidates} margin={{ top: 8, right: 12, bottom: 4, left: -12 }}>
                  <CartesianGrid stroke={GRID} strokeOpacity={0.4} vertical={false} />
                  <XAxis dataKey="k" tick={AXIS} />
                  <YAxis tick={AXIS} domain={[0, 1]} />
                  <Tooltip {...TOOLTIP} formatter={(v: number) => [v?.toFixed(3), "Silhouette"]} labelFormatter={(l) => `${l} groups`} />
                  <Bar dataKey="silhouette" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                    {data.candidates.map((c) => (
                      <Cell key={c.k} fill={c.k === data.k ? SERIES : REFERENCE} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <p className="text-[10px] text-muted-foreground">Blue: the count used.</p>
            </div>
          </div>

          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {data.segments.map((s) => (
              <div key={s.segment} className="rounded-lg border border-border/30 bg-muted/10 p-3">
                <p className="text-[12px] font-semibold flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: segmentColor(s.segment) }} aria-hidden="true" />
                  Segment {s.segment}
                  <span className="font-normal text-muted-foreground">· {s.rows.toLocaleString()} rows ({s.pct}%)</span>
                </p>
                <ul className="mt-1.5 space-y-0.5">
                  {s.traits.slice(0, 5).map((t) => (
                    <li key={t.column} className="text-[11px] leading-snug">{traitText(t)}</li>
                  ))}
                  {s.traits.length === 0 && <li className="text-[11px] text-muted-foreground">Nothing stands out.</li>}
                </ul>
              </div>
            ))}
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
