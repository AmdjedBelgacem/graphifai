"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
} from "recharts";
import { apiClient } from "@/lib/api-client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { GitCompare, ChevronRight, BarChart3, Radar as RadarIcon } from "lucide-react";

// Must match backend/app/services/evaluation.py HIGHER_IS_BETTER.
const LOWER_IS_BETTER = new Set(["rmse", "mae", "median_ae", "mape", "log_loss", "brier"]);
const UNIT_SCORES = new Set([
  "accuracy", "balanced_accuracy", "precision_macro", "recall_macro", "f1_macro", "f1_weighted",
  "roc_auc", "average_precision",
]);

const CHART_COLORS = [
  "hsl(var(--foreground))",
  "hsl(var(--primary))",
  "hsl(var(--chart-2, 210 80% 50%))",
  "hsl(var(--chart-3, 142 70% 45%))",
  "hsl(var(--chart-4, 38 92% 50%))",
];

export default function ModelComparisonPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [chartView, setChartView] = useState<"bar" | "radar">("radar");

  const { data: modelsData } = useQuery({
    queryKey: ["models", slug],
    queryFn: () => apiClient.get<{ data: any[] }>(`/workspaces/${slug}/models`),
  });

  const models = (modelsData?.data ?? []).filter((m: any) => m.status === "completed");

  const modelDetails = useQuery({
    queryKey: ["compare-models", slug, ...selectedIds.sort()],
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
    } else if (selectedIds.length < 5) {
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
    const row: any = { name: key.replace(/_/g, " ") };
    comparisonData.forEach((m: any) => {
      row[m.name] = valueOf(m, key);
    });
    return row;
  });

  // The radar shares one 0–1 scale, so it only shows scores that live on it.
  const radarData = filteredMetrics.filter((key) => UNIT_SCORES.has(key)).map((key) => {
    const row: any = { metric: key.replace(/_/g, " ") };
    comparisonData.forEach((m: any) => {
      row[m.name] = valueOf(m, key);
    });
    return row;
  });

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <button onClick={() => router.push(`/w/${slug}/studio/models`)} className="hover:text-foreground transition-smooth">Models</button>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="text-foreground font-medium">Compare</span>
      </nav>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Model Comparison</h1>
        <p className="mt-1 text-sm text-muted-foreground">Select 2–5 models to compare metrics and performance</p>
      </div>

      {/* Model Selector Chips */}
      <div className="flex flex-wrap gap-2">
        {models.map((m: any) => {
          const selected = selectedIds.includes(m.id);
          return (
            <button
              key={m.id}
              onClick={() => toggleModel(m.id)}
              className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm transition-smooth ${
                selected
                  ? "border-foreground bg-foreground/10 ring-1 ring-foreground"
                  : "border-border bg-background hover:bg-muted"
              }`}
            >
              <GitCompare className="h-3.5 w-3.5" />
              <span className="font-medium">{m.name}</span>
              <Badge variant="secondary" className="text-[10px]">v{m.version}</Badge>
              <span className="text-[11px] text-muted-foreground">{m.algorithm}</span>
            </button>
          );
        })}
      </div>

      {/* Comparison Results */}
      {comparisonData.length >= 2 && (
        <div className="space-y-4">
          {/* Metric Cards Grid */}
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(comparisonData.length, 3)}, minmax(0, 1fr))` }}>
            {comparisonData.map((m: any, idx: number) => (
              <Card key={m.id} className={m.isDeployed ? "border-emerald-500/30" : ""}>
                <CardContent className="p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="h-3 w-3 rounded-full" style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }} />
                    <h3 className="text-sm font-semibold truncate">{m.name}</h3>
                    <Badge variant="secondary" className="text-[10px]">v{m.version}</Badge>
                    {m.isDeployed && <Badge variant="success" className="text-[10px]">Deployed</Badge>}
                  </div>
                  <p className="text-[11px] text-muted-foreground mb-3">{m.algorithm} &middot; {m.task}</p>
                  <div className="space-y-1">
                    {m.metrics && Object.entries(m.metrics).filter(([k]) => !k.includes("matrix")).slice(0, 8).map(([k, v]: [string, any]) => (
                      <div key={k} className="flex justify-between text-xs">
                        <span className="text-muted-foreground truncate mr-2">{k.replace(/_/g, " ")}</span>
                        <span className="font-medium shrink-0">
                          {typeof v === "number"
                            ? k.includes("r2") || k.includes("auc")
                              ? v.toFixed(4)
                              : (v * 100).toFixed(1) + "%"
                            : String(v)}
                        </span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Chart Toggle */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setChartView("radar")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                chartView === "radar" ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              <RadarIcon className="h-3 w-3" /> Radar
            </button>
            <button
              onClick={() => setChartView("bar")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                chartView === "bar" ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              <BarChart3 className="h-3 w-3" /> Bar
            </button>
          </div>

          {/* Charts */}
          <Card>
            <CardContent className="p-6">
              <h3 className="text-sm font-semibold mb-4">Metrics Comparison</h3>
              <ResponsiveContainer width="100%" height={350}>
                {chartView === "radar" ? (
                  <RadarChart data={radarData}>
                    <PolarGrid stroke="hsl(var(--border))" />
                    <PolarAngleAxis dataKey="metric" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                    <PolarRadiusAxis angle={30} domain={[0, 1]} tick={{ fontSize: 9 }} stroke="hsl(var(--muted-foreground))" />
                    <Tooltip
                      contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px" }}
                    />
                    <Legend />
                    {comparisonData.map((m: any, idx: number) => (
                      <Radar
                        key={m.id}
                        name={m.name}
                        dataKey={m.name}
                        stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                        fillOpacity={0.1}
                      />
                    ))}
                  </RadarChart>
                ) : (
                  <BarChart data={barData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                    <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                    <Tooltip
                      contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px" }}
                    />
                    <Legend />
                    {comparisonData.map((m: any, idx: number) => (
                      <Bar
                        key={m.id}
                        dataKey={m.name}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                        radius={[4, 4, 0, 0]}
                      />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </CardContent>
          </Card>

          {/* Winner Summary */}
          {filteredMetrics.length > 0 && (
            <Card>
              <CardContent className="p-4">
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Best Per Metric</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {filteredMetrics.map((metric) => {
                    const lowerIsBetter = LOWER_IS_BETTER.has(metric);
                    const sorted = comparisonData
                      .filter((m: any) => valueOf(m, metric) !== null)
                      .sort((a: any, b: any) => {
                        const va = valueOf(a, metric)!;
                        const vb = valueOf(b, metric)!;
                        return lowerIsBetter ? va - vb : vb - va;
                      });
                    const best = sorted[0];
                    if (!best) return null;
                    return (
                      <div key={metric} className="rounded-lg bg-muted/50 px-3 py-2">
                        <p className="text-[10px] text-muted-foreground uppercase">{metric.replace(/_/g, " ")}</p>
                        <p className="text-xs font-semibold truncate">{best?.name} <span className="text-muted-foreground font-normal">v{best?.version}</span></p>
                        <p className="text-[11px] text-muted-foreground">{best?.metrics?.[metric]?.toFixed?.(4) ?? best?.metrics?.[metric]}</p>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Empty State */}
      {selectedIds.length === 0 && (
        <Card>
          <CardContent className="p-12 text-center">
            <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-4">
              <GitCompare className="h-6 w-6 text-muted-foreground" />
            </div>
            <p className="text-sm font-medium text-foreground">Select 2 or more models to compare</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
