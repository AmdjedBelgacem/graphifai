"use client";

import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, Loader2, ScanSearch } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { AXIS, GRID, REFERENCE, SERIES, TOOLTIP, fmtNumber } from "./DatasetCharts";
import { downloadFromApi } from "./download";
import { Button } from "@/components/ui/button";
import { Section, Group, Notice, NativeSelect, MetricStrip, Metric, EmptyState, Table, Th, Td } from "@/components/workbench";
import { SaveAnalysis, SavedAnalyses } from "./AnalysisModels";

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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1.5">
          <span className="block text-subhead font-medium">Flag</span>
          <NativeSelect id="anom-share" data-tour="unusual-share" value={share} className="w-48" onChange={(e) => { setShare(e.target.value); setRun(true); }}>
            {SHARES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </NativeSelect>
        </label>
        {!run && <Button variant="primary" size="sm" className="mb-1" onClick={() => setRun(true)} data-tour="unusual-run">Find unusual rows</Button>}
        {isFetching && <Loader2 className="mb-2 h-4 w-4 animate-spin text-muted-foreground" />}
        <div className="flex-1" />
        {data && (
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={download} disabled={downloading}>
              {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              Export CSV
            </Button>
            <SaveAnalysis slug={slug} datasetId={datasetId} kind="anomalies" params={{ share: share ? Number(share) : null }} />
          </div>
        )}
      </div>

      {!run && (
        <Group>
          <EmptyState icon={ScanSearch} title="Find rows that stand apart"
            description="Scores how unusual each row is (isolation forest) and says which values make the top rows stand out." />
        </Group>
      )}
      {error && <Notice tone="destructive">{(error as Error).message}</Notice>}

      {data && (
        <>
          <MetricStrip className="@2xl:grid-cols-3" tour="unusual-metrics">
            <Metric label="Flagged" value={data.flagged.toLocaleString()} detail={`${data.flagged_pct}% of ${data.rows_total.toLocaleString()} rows`} />
            <Metric label="Cut-off" value={fmtNumber(data.threshold, 3)} detail={data.rule} />
            <Metric label="Fitted on" value={data.rows_fitted.toLocaleString()} detail={data.sampled ? "a sample, scored on all rows" : "all rows"} />
          </MetricStrip>

          <Section tour="unusual-chart" title="How unusual the rows are" description="Rows per score. Dashed line: the cut-off; rows to its right are flagged.">
            <Group padded>
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={hist} margin={{ top: 8, right: 12, bottom: 4, left: -12 }} barCategoryGap={1}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="mid" type="number" domain={["dataMin", "dataMax"]} tick={AXIS} tickFormatter={(v) => fmtNumber(v, 2)} />
                  <YAxis tick={AXIS} allowDecimals={false} />
                  <Tooltip {...TOOLTIP} formatter={(v: number) => [v.toLocaleString(), "Rows"]}
                    labelFormatter={(_l, p) => p?.[0] ? `Score ${fmtNumber(p[0].payload.start, 3)}–${fmtNumber(p[0].payload.end, 3)}` : ""} />
                  <Bar dataKey="count" fill={SERIES} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <ReferenceLine x={data.threshold} stroke={REFERENCE} strokeDasharray="4 4" />
                </BarChart>
              </ResponsiveContainer>
            </Group>
          </Section>

          <Section tour="unusual-rows" title={`Most unusual rows${data.top.length < data.flagged ? ` (top ${data.top.length})` : ""}`}
            description="Row numbers count data rows from 1. Select a row for its values.">
            {data.top.length === 0 ? (
              <Group><EmptyState title="No row passes the cut-off" /></Group>
            ) : (
              <Group>
                <Table>
                  <thead>
                    <tr>
                      <Th className="w-16">Row</Th>
                      <Th align="right" className="w-20">Score</Th>
                      <Th>Why it stands out</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.top.map((r) => (
                      <Fragment key={r.row}>
                        <tr className="cursor-pointer hover:bg-fill/60" onClick={() => setOpen(open === r.row ? null : r.row)} aria-expanded={open === r.row}>
                          <Td className="tabular-nums">{r.row}</Td>
                          <Td align="right">{r.score.toFixed(3)}</Td>
                          <Td>{r.reasons.map(reasonText).join("; ")}</Td>
                        </tr>
                        {open === r.row && (
                          <tr>
                            <td colSpan={3} className="bg-background/60 px-3 py-2.5 shadow-[inset_0_-0.5px_0_var(--separator)]">
                              <div className="flex flex-wrap gap-x-5 gap-y-1 text-subhead text-muted-foreground">
                                {Object.entries(r.values).map(([c, v]) => (
                                  <span key={c}><span className="font-medium text-foreground">{c}</span> {v ?? "—"}</span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </Table>
              </Group>
            )}
            <p className="text-subhead text-muted-foreground">
              Used: {data.columns_used.join(", ")}.
              {Object.keys(data.left_out).length > 0 && ` Left out: ${Object.entries(data.left_out).map(([c, r]) => `${c} (${r})`).join(", ")}.`}
            </p>
          </Section>
        </>
      )}
      <SavedAnalyses slug={slug} kind="anomalies" />
    </div>
  );
}
