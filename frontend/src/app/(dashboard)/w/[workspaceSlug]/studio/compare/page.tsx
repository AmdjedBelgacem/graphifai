"use client";

import { metricLabel } from "@/components/dashboard/model-detail/EvaluationSection";
import { algoName } from "@/components/dashboard/model-detail/algorithms";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
} from "recharts";
import { Check, GitCompare, Loader2 } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/motion";
import { AXIS, GRID, TOOLTIP } from "@/components/dashboard/dataset-detail/DatasetCharts";
import {
  SplitView, ListPane, MainPane, Section, Group, EmptyState, Notice, Table, Th, Td, Tag,
} from "@/components/workbench";

// Must match backend/app/services/evaluation.py HIGHER_IS_BETTER.
const LOWER_IS_BETTER = new Set(["rmse", "mae", "median_ae", "mape", "log_loss", "brier"]);
const UNIT_SCORES = new Set([
  "accuracy", "balanced_accuracy", "precision_macro", "recall_macro", "f1_macro", "f1_weighted",
  "roc_auc", "average_precision",
]);

const MAX_MODELS = 5;
/** One fixed categorical colour per selected model (validated light + dark). */
const seriesColor = (idx: number) => `var(--viz-cat-${(idx % 8) + 1})`;
/** Chart key: name + version, so two versions of one model don't collide. */
const seriesKey = (m: any) => `${m.name} v${m.version}`;

/** A checklist row: a real checkbox, so selection is keyboard- and screen-reader-friendly. */
function CheckRow({
  checked,
  disabled,
  onChange,
  title,
  subtitle,
  color,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  color?: string;
}) {
  return (
    <label
      data-tour="compare-row"
      className={cn(
        "flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2 transition-colors hover:bg-fill",
        disabled && "cursor-not-allowed opacity-50 hover:bg-transparent"
      )}
    >
      <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={onChange} />
      <span
        className={cn(
          "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] transition-colors peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/40",
          checked ? "bg-primary text-primary-foreground" : "bg-card ring-1 ring-separator"
        )}
        aria-hidden="true"
      >
        {checked && <Check className="h-3 w-3" strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-callout font-medium text-foreground">{title}</span>
        {subtitle && <span className="mt-px block truncate text-subhead text-muted-foreground">{subtitle}</span>}
      </span>
      {color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />}
    </label>
  );
}

export default function ModelComparisonPage() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [chartView, setChartView] = useState<"bar" | "radar">("radar");
  const [query, setQuery] = useState("");
  // Phones show one pane at a time: the checklist until "Compare" is tapped.
  const [showingList, setShowingList] = useState(true);

  const { data: modelsData, isLoading: modelsLoading } = useQuery({
    queryKey: ["models", slug],
    queryFn: () => apiClient.get<{ data: any[] }>(`/workspaces/${slug}/models?limit=500`),
  });

  const models = useMemo(() => (modelsData?.data ?? []).filter((m: any) => m.status === "completed"), [modelsData]);
  const visible = useMemo(
    () =>
      query
        ? models.filter((m: any) => `${m.name} ${m.algorithm}`.toLowerCase().includes(query.toLowerCase()))
        : models,
    [models, query]
  );

  const modelDetails = useQuery({
    queryKey: ["compare-models", slug, ...[...selectedIds].sort()],
    queryFn: async () => {
      if (selectedIds.length < 2) return [];
      const res = await apiClient.post<{ models: any[]; comparison: any[] }>(
        `/workspaces/${slug}/models/compare`,
        { body: { model_ids: selectedIds } },
      );
      return res?.models ?? [];
    },
    enabled: selectedIds.length >= 2,
  });

  const comparisonData = modelDetails.data ?? [];

  const toggleModel = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((x) => x !== id));
    } else if (selectedIds.length < MAX_MODELS) {
      setSelectedIds([...selectedIds, id]);
    }
  };

  // Build metric chart data
  const allMetrics = new Set<string>();
  comparisonData.forEach((m: any) => {
    if (m.metrics) Object.keys(m.metrics).forEach((k) => allMetrics.add(k));
  });
  const filteredMetrics = Array.from(allMetrics).filter(
    (k) => !k.includes("matrix") && !k.includes("confusion") && !k.includes("time") && k !== "direction_accuracy",
  );
  // A model without a metric shows a gap, never a fake 0.
  const valueOf = (m: any, key: string): number | null => {
    const v = m.metrics?.[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };

  const barData = filteredMetrics.map((key) => {
    const row: any = { name: metricLabel(key) };
    comparisonData.forEach((m: any) => {
      row[seriesKey(m)] = valueOf(m, key);
    });
    return row;
  });

  // The radar shares one 0–1 scale, so it only shows scores that live on it.
  const radarData = filteredMetrics.filter((key) => UNIT_SCORES.has(key)).map((key) => {
    const row: any = { metric: metricLabel(key) };
    comparisonData.forEach((m: any) => {
      row[seriesKey(m)] = valueOf(m, key);
    });
    return row;
  });

  /** Best model per metric (LOWER_IS_BETTER decides the direction). */
  const bestOf = (metric: string) => {
    const lowerIsBetter = LOWER_IS_BETTER.has(metric);
    const sorted = comparisonData
      .filter((m: any) => valueOf(m, metric) !== null)
      .sort((a: any, b: any) => {
        const va = valueOf(a, metric)!;
        const vb = valueOf(b, metric)!;
        return lowerIsBetter ? va - vb : vb - va;
      });
    return sorted[0] ?? null;
  };

  // Colour follows the order models were picked in, in the list and in the charts.
  const colorFor = (id: string) => {
    const i = selectedIds.indexOf(id);
    return i >= 0 ? seriesColor(i) : undefined;
  };
  const ordered = [...comparisonData].sort((a: any, b: any) => selectedIds.indexOf(a.id) - selectedIds.indexOf(b.id));

  const list = (
    <ListPane
      title="Compare"
      count={selectedIds.length > 0 ? selectedIds.length : undefined}
      search={models.length > 0 ? { value: query, onChange: setQuery, placeholder: "Search models" } : undefined}
      actions={
        selectedIds.length > 0 && (
          // Phones: the comparison is a second screen. The footer sits under the tab bar there, so this lives in the header.
          <Button size="sm" variant="primary" className="lg:hidden" data-tour="compare-open" onClick={() => setShowingList(false)}>
            Compare
          </Button>
        )
      }
      footer={
        selectedIds.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="flex-1 text-subhead tabular-nums text-muted-foreground" data-tour={`compare-count-${selectedIds.length}`}>
              {selectedIds.length} of {MAX_MODELS} selected
            </span>
            <Button size="sm" variant="ghost" data-tour="compare-clear" onClick={() => setSelectedIds([])}>
              Clear
            </Button>
          </div>
        )
      }
    >
      {modelsLoading ? (
        <div className="space-y-1 px-1 pt-1">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 rounded-[8px]" />
          ))}
        </div>
      ) : models.length === 0 ? (
        <EmptyState icon={GitCompare} title="No trained models" description="Train at least two models to compare them." />
      ) : (
        <div className="space-y-px">
          <p className="px-2.5 pb-1 text-subhead text-muted-foreground">Pick 2 to {MAX_MODELS} models.</p>
          {visible.map((m: any) => {
            const checked = selectedIds.includes(m.id);
            return (
              <CheckRow
                key={m.id}
                checked={checked}
                disabled={!checked && selectedIds.length >= MAX_MODELS}
                onChange={() => toggleModel(m.id)}
                title={`${m.name} v${m.version}`}
                subtitle={algoName(m.algorithm)}
                color={colorFor(m.id)}
              />
            );
          })}
          {visible.length === 0 && <p className="px-3 py-8 text-center text-callout text-muted-foreground">No models match “{query}”.</p>}
        </div>
      )}
    </ListPane>
  );


  let body: React.ReactNode;
  if (selectedIds.length === 0) {
    body = (
      <EmptyState
        icon={GitCompare}
        title="Select 2 or more models to compare"
        description="Their test scores side by side, with the best one per metric marked."
      />
    );
  } else if (selectedIds.length === 1) {
    body = <EmptyState icon={GitCompare} title="Select one more model" description={`Up to ${MAX_MODELS} models can be compared at once.`} />;
  } else if (modelDetails.isLoading) {
    body = (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full rounded-[12px]" />
        <Skeleton className="h-80 w-full rounded-[12px]" />
      </div>
    );
  } else if (modelDetails.isError) {
    body = (
      <Notice
        tone="destructive"
        title="Could not load the comparison"
        action={
          <Button size="sm" variant="secondary" onClick={() => modelDetails.refetch()}>
            Retry
          </Button>
        }
      >
        {(modelDetails.error as Error)?.message}
      </Notice>
    );
  } else if (comparisonData.length >= 2) {
    body = (
      <>
        <Section title="Models" tour="compare-models">
          <Group>
            <Table>
              <thead>
                <tr>
                  <Th>Model</Th>
                  <Th>Algorithm</Th>
                  <Th>Task</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((m: any) => (
                  <tr key={m.id}>
                    <Td>
                      <span className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorFor(m.id) }} aria-hidden="true" />
                        <span className="font-medium">{m.name}</span>
                        <span className="text-muted-foreground">v{m.version}</span>
                      </span>
                    </Td>
                    <Td className="text-muted-foreground">{algoName(m.algorithm)}</Td>
                    <Td className="text-muted-foreground">{m.task ?? "—"}</Td>
                    <Td>{m.is_deployed ? <Tag tone="success">Deployed</Tag> : <span className="text-muted-foreground">Not deployed</span>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Group>
        </Section>

        {filteredMetrics.length > 0 && (
          <Section tour="compare-scores" title="Test scores" description="The best value per metric is marked; for errors (RMSE, MAE …) lower is better.">
            <Group>
              <Table>
                <thead>
                  <tr>
                    <Th>Metric</Th>
                    {ordered.map((m: any) => (
                      <Th key={m.id} align="right">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colorFor(m.id) }} aria-hidden="true" />
                          {m.name} v{m.version}
                        </span>
                      </Th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredMetrics.map((metric) => {
                    const best = bestOf(metric);
                    return (
                      <tr key={metric}>
                        <Td className="whitespace-nowrap text-muted-foreground">
                          {metricLabel(metric)}
                          {LOWER_IS_BETTER.has(metric) && <span className="ml-1.5 text-[11px]">lower is better</span>}
                        </Td>
                        {ordered.map((m: any) => {
                          const v = valueOf(m, metric);
                          const isBest = best?.id === m.id;
                          return (
                            <Td key={m.id} align="right" className={cn(isBest && "font-semibold")}>
                              {v === null ? (
                                <span className="text-muted-foreground">—</span>
                              ) : (
                                <span className="inline-flex items-center gap-1">
                                  {isBest && <Check className="h-3.5 w-3.5 text-success" aria-label="Best" />}
                                  {v.toFixed(4)}
                                </span>
                              )}
                            </Td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </Group>
          </Section>
        )}

        <Section
          tour={chartView === "radar" ? "compare-chart" : "compare-chart-bar"}
          title="Chart"
          description={chartView === "radar" ? "Scores on a 0–1 scale only." : "Every metric on its own scale."}
          actions={
            <SegmentedControl
              size="sm"
              ariaLabel="Chart type"
              value={chartView}
              onChange={setChartView}
              options={[
                { value: "radar", label: "Radar" },
                { value: "bar", label: "Bar" },
              ]}
            />
          }
        >
          {chartView === "radar" && radarData.length === 0 ? (
            <Notice>These models have no 0–1 scores (accuracy, F1, AUC …). Switch to Bar to see every metric.</Notice>
          ) : (
            <Group padded>
              <ResponsiveContainer width="100%" height={350}>
                {chartView === "radar" ? (
                  <RadarChart data={radarData}>
                    <PolarGrid stroke={GRID} />
                    <PolarAngleAxis dataKey="metric" tick={AXIS} />
                    <PolarRadiusAxis angle={30} domain={[0, 1]} tick={AXIS} />
                    <Tooltip {...TOOLTIP} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {ordered.map((m: any) => (
                      <Radar
                        key={m.id}
                        name={seriesKey(m)}
                        dataKey={seriesKey(m)}
                        stroke={colorFor(m.id)}
                        fill={colorFor(m.id)}
                        fillOpacity={0.1}
                        isAnimationActive={false}
                      />
                    ))}
                  </RadarChart>
                ) : (
                  <BarChart data={barData}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="name" tick={AXIS} tickLine={false} />
                    <YAxis tick={AXIS} tickLine={false} axisLine={false} />
                    <Tooltip {...TOOLTIP} cursor={{ fill: "var(--fill)" }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {ordered.map((m: any) => (
                      <Bar key={m.id} dataKey={seriesKey(m)} fill={colorFor(m.id)} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </Group>
          )}
        </Section>
      </>
    );
  } else {
    body = <Notice tone="warning">Some selected models could not be found. Pick them again.</Notice>;
  }

  return (
    <SplitView selected={selectedIds.length > 0 && !showingList} list={list}>
      <MainPane
        title="Compare models"
        back={{ onClick: () => setShowingList(true), label: "Models" }}
        meta={
          selectedIds.length >= 2 && modelDetails.isFetching ? (
            <span className="flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Loading scores…
            </span>
          ) : (
            `${selectedIds.length} of ${MAX_MODELS} models selected`
          )
        }
      >
        {body}
      </MainPane>
    </SplitView>
  );
}
