"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, Cell } from "recharts";
import { Download, Loader2, Shapes } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { AXIS, GRID, REFERENCE, SERIES, TOOLTIP, fmtNumber } from "./DatasetCharts";
import { downloadFromApi } from "./download";
import { Button } from "@/components/ui/button";
import { Section, Group, Notice, NativeSelect, MetricStrip, Metric, EmptyState } from "@/components/workbench";
import { SaveAnalysis, SavedAnalyses } from "./AnalysisModels";

/* Shape written by backend/app/services/segments.py (find_segments) */
type Trait =
  | { column: string; kind: "numeric"; segment_mean: number; segment_median: number; overall_mean: number; difference: number }
  | { column: string; kind: "categorical"; value: string; segment_share: number; overall_share: number; difference: number };

type Method = "kmeans" | "gmm" | "hierarchical" | "density" | "dbscan";
const METHODS: { value: Method; label: string; help: string }[] = [
  { value: "kmeans", label: "k-means", help: "round groups of similar size" },
  { value: "gmm", label: "Gaussian mixture", help: "groups of any shape and spread, with membership probabilities" },
  { value: "hierarchical", label: "Hierarchical (Ward)", help: "merges the closest rows step by step" },
  { value: "density", label: "Density (HDBSCAN)", help: "finds the count itself; scattered rows are noise" },
  { value: "dbscan", label: "DBSCAN", help: "classic density groups; distance read off the data, scattered rows are noise" },
];

interface SegmentReport {
  method?: Method;
  k: number;
  picked: "silhouette" | "requested" | "bic" | "density";
  noise?: { rows: number; pct: number } | null;
  membership?: number | null;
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
export const segmentColor = (n: number) => (n === 0 ? REFERENCE : `var(--viz-cat-${((n - 1) % 8) + 1})`);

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
  const [method, setMethod] = useState<Method>("kmeans");
  const isDensity = method === "density" || method === "dbscan";
  const [run, setRun] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const query = `?method=${method}${k && !isDensity ? `&k=${k}` : ""}`;
  const { data, isFetching, error } = useQuery({
    queryKey: ["segments", datasetId, k, method],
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

  const m = METHODS.find((x) => x.value === method);
  const legendDot = "inline-flex items-center gap-1.5 text-subhead text-muted-foreground";
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1.5">
          <span className="block text-subhead font-medium">Method</span>
          <NativeSelect id="seg-method" data-tour="segments-method" value={method} title={m?.help} className="w-52"
            onChange={(e) => { setMethod(e.target.value as Method); setRun(true); }}>
            {METHODS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </NativeSelect>
        </label>
        <label className="space-y-1.5">
          <span className="block text-subhead font-medium">Groups</span>
          <NativeSelect id="seg-k" data-tour="segments-groups" value={isDensity ? "" : (k ?? "")} disabled={isDensity} className="w-44"
            onChange={(e) => { setK(e.target.value ? Number(e.target.value) : null); setRun(true); }}>
            <option value="">Pick automatically</option>
            {[2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}
          </NativeSelect>
        </label>
        {!run && <Button variant="primary" size="sm" className="mb-1" onClick={() => setRun(true)} data-tour="segments-run">Find segments</Button>}
        {isFetching && <Loader2 className="mb-2 h-4 w-4 animate-spin text-muted-foreground" />}
        <div className="flex-1" />
        {data && (
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={download} disabled={downloading}>
              {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              Export CSV
            </Button>
            <SaveAnalysis slug={slug} datasetId={datasetId} kind="segments" params={{ method, k: isDensity ? null : k }} />
          </div>
        )}
      </div>

      {!run && (
        <Group>
          <EmptyState icon={Shapes} title="Find groups of similar rows"
            description={`${m?.label}: ${m?.help}. The number of groups is picked by how well they separate unless you choose one. Save the result to give new files the same segments.`} />
        </Group>
      )}
      {error && <Notice tone="destructive">{(error as Error).message}</Notice>}

      {data && (
        <>
          <MetricStrip>
            <Metric label="Segments" value={data.k}
              detail={data.picked === "silhouette" ? "best separation" : data.picked === "bic" ? "best BIC" : data.picked === "density" ? "found by density" : "your choice"} />
            <Metric label="Separation" value={data.silhouette == null ? "—" : data.silhouette.toFixed(2)} detail={`silhouette · ${STRUCTURE[data.structure]}`} />
            {data.noise ? (
              <Metric label="Noise" value={data.noise.rows.toLocaleString()} detail={`${data.noise.pct}% of rows`} />
            ) : (
              <Metric label="Membership" value={data.membership != null ? `${(data.membership * 100).toFixed(0)}%` : "—"} detail="average certainty" />
            )}
            <Metric label="Rows" value={data.rows_total.toLocaleString()} detail={data.sampled ? `fitted on ${data.rows_fitted.toLocaleString()}` : undefined} />
          </MetricStrip>
          {data.message && <Notice tone="info">{data.message}</Notice>}

          <div className="grid gap-6 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Section title="Map of the rows"
              description={`The two directions that spread the rows most (PCA${data.explained_variance.length === 2 ? `, ${Math.round((data.explained_variance[0] + data.explained_variance[1]) * 100)}% of the spread` : ""}). Up to 2,000 rows.`}>
              <Group padded>
                <ResponsiveContainer width="100%" height={260}>
                  <ScatterChart margin={{ top: 8, right: 12, bottom: 4, left: -12 }}>
                    <CartesianGrid stroke={GRID} />
                    <XAxis dataKey="x" type="number" tick={AXIS} tickFormatter={(v) => fmtNumber(v, 2)} name="Direction 1" />
                    <YAxis dataKey="y" type="number" tick={AXIS} tickFormatter={(v) => fmtNumber(v, 2)} name="Direction 2" />
                    <Tooltip {...TOOLTIP} cursor={false} formatter={(v: number, name: string) => [fmtNumber(v, 3), name]} labelFormatter={() => ""} />
                    {data.segments.map((sg) => (
                      <Scatter key={sg.segment} name={`Segment ${sg.segment}`} isAnimationActive={false}
                        data={data.scatter.filter((p) => p.segment === sg.segment)} fill={segmentColor(sg.segment)} fillOpacity={0.75} shape="circle" />
                    ))}
                    {data.noise && data.noise.rows > 0 && (
                      <Scatter name="Noise" isAnimationActive={false} data={data.scatter.filter((p) => p.segment === 0)}
                        fill={REFERENCE} fillOpacity={0.5} shape="cross" />
                    )}
                  </ScatterChart>
                </ResponsiveContainer>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1" aria-label="Legend">
                  {data.segments.map((sg) => (
                    <span key={sg.segment} className={legendDot}>
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: segmentColor(sg.segment) }} aria-hidden="true" />
                      Segment {sg.segment}
                    </span>
                  ))}
                  {data.noise && data.noise.rows > 0 && (
                    <span className={legendDot}><span className="h-2.5 w-2.5" style={{ background: REFERENCE }} aria-hidden="true" />Noise</span>
                  )}
                </div>
              </Group>
            </Section>

            <Section title="Separation by number of groups" description="Silhouette: 1 = tight, distinct groups; near 0 = overlapping. Blue is the count used.">
              <Group padded>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={data.candidates} margin={{ top: 8, right: 12, bottom: 4, left: -12 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="k" tick={AXIS} />
                    <YAxis tick={AXIS} domain={[0, 1]} />
                    <Tooltip {...TOOLTIP} formatter={(v: number) => [v?.toFixed(3), "Silhouette"]} labelFormatter={(l) => `${l} groups`} />
                    <Bar dataKey="silhouette" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                      {data.candidates.map((c) => <Cell key={c.k} fill={c.k === data.k ? SERIES : REFERENCE} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </Group>
            </Section>
          </div>

          <Section title="What sets each segment apart">
            <Group rows>
              {data.segments.map((sg) => (
                <div key={sg.segment} className="grid gap-2 px-4 py-3 @2xl:grid-cols-[12rem_minmax(0,1fr)]">
                  <p className="flex items-center gap-2 text-callout font-medium">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: segmentColor(sg.segment) }} aria-hidden="true" />
                    Segment {sg.segment}
                    <span className="font-normal text-muted-foreground">{sg.rows.toLocaleString()} rows · {sg.pct}%</span>
                  </p>
                  <ul className="space-y-0.5 text-callout text-foreground">
                    {sg.traits.slice(0, 5).map((t) => <li key={t.column}>{traitText(t)}</li>)}
                    {sg.traits.length === 0 && <li className="text-muted-foreground">Nothing stands out.</li>}
                  </ul>
                </div>
              ))}
            </Group>
            <p className="text-subhead text-muted-foreground">
              Used: {data.columns_used.join(", ")}.
              {Object.keys(data.left_out).length > 0 && ` Left out: ${Object.entries(data.left_out).map(([c, r]) => `${c} (${r})`).join(", ")}.`}
            </p>
          </Section>
        </>
      )}
      <SavedAnalyses slug={slug} kind="segments" />
    </div>
  );
}
