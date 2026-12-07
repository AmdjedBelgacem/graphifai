"use client";

import { useParams, useRouter } from "next/navigation";
import { useState, useCallback, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { WhatIfSlider } from "@/components/dashboard/WhatIfSlider";
import { WhatIfButtonGroup } from "@/components/dashboard/WhatIfButtonGroup";
import { ModelOutputCard } from "@/components/dashboard/ModelOutputCard";
import { BaselineComparisonCard } from "@/components/dashboard/BaselineComparisonCard";
import { SHAPContributionsCard } from "@/components/dashboard/SHAPContributionsCard";
import { AnalyzerInsightCard } from "@/components/dashboard/AnalyzerInsightCard";
import { MobileTopBar } from "@/components/dashboard/MobileTopBar";
import { MobileBottomNav } from "@/components/dashboard/MobileBottomNav";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  ArrowLeft,
  RotateCcw,
  Save,
  Settings,
  Loader2,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";

interface ModelDetail {
  id: string;
  name: string;
  task: string;
  algorithm: string;
  status: string;
  feature_columns: string[];
  target_column: string;
  training_dataset_id: string;
  date_column?: string | null;
  hyperparameters?: { column_roles?: { text?: string[]; high_cardinality?: string[] } } | null;
  evaluation?: { plots?: { forecast?: { future?: { dates: string[] } } } } | null;
  shap_values: {
    global: Record<string, number>;
    samples: Array<{ features: Record<string, unknown>; values: Record<string, number> }>;
  } | null;
}

interface ColumnMeta {
  name: string;
  dtype: string;
  missing_count: number;
  missing_pct: number;
  unique_count: number;
  mean?: number;
  std?: number;
  min?: number;
  max?: number;
  top_values?: Array<{ value: string; count: number; pct: number }> | Record<string, number>;
}

interface DatasetDetail {
  columns_meta: ColumnMeta[];
  row_count: number;
}

interface PredictionResult {
  prediction: number | string;
  label?: string;
  confidence: number | null;
  probabilities?: Record<string, number> | null;
  interval?: { lower: number; upper: number; level: number } | null;
  shap_explanation: {
    base_value: number;
    contributions: Record<string, number>;
  } | null;
}

type FeatureDef = {
  name: string;
  label: string;
  type: "slider" | "select" | "toggle" | "button_group" | "text" | "combo";
  dtype: string;
  min?: number;
  max?: number;
  default: number | string | boolean;
  options?: string[];
  prefix?: string;
  step?: number;
};

function optionsOf(meta: ColumnMeta | undefined): string[] {
  if (!meta?.top_values) return [];
  return Array.isArray(meta.top_values) ? meta.top_values.map((tv) => tv.value) : Object.keys(meta.top_values);
}

function buildFeatureDefs(
  featureColumns: string[],
  columnsMeta: ColumnMeta[],
  roles?: { text?: string[]; high_cardinality?: string[] },
): FeatureDef[] {
  return featureColumns.map((colName) => {
    const meta = columnsMeta.find((c) => c.name === colName);
    const label = colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    // Free text is typed; many-valued categories are typed with suggestions
    // (any value works: unseen ones get the average effect).
    if (roles?.text?.includes(colName)) {
      return { name: colName, label, type: "text" as const, dtype: "text", default: "" };
    }
    if (roles?.high_cardinality?.includes(colName)) {
      const options = optionsOf(meta);
      return { name: colName, label, type: "combo" as const, dtype: "category", default: options[0] ?? "", options };
    }
    if (!meta) {
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "select" as const,
        dtype: "unknown",
        default: "",
        options: [],
      };
    }

    const dtype = meta.dtype || "object";
    const isNumeric = dtype.includes("int") || dtype.includes("float");
    const isBool = dtype === "bool" || (meta.unique_count === 2 && !isNumeric);
    const isLowCardinality = meta.unique_count <= 10 && meta.unique_count > 2;

    if (isBool) {
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "toggle" as const,
        dtype,
        default: false,
      };
    }

    if (isNumeric) {
      const min = meta.min ?? 0;
      const max = meta.max ?? 100;
      const mean = meta.mean ?? (min + max) / 2;
      const step = max - min > 100 ? 1 : max - min > 10 ? 0.1 : 0.01;
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "slider" as const,
        dtype,
        min,
        max,
        default: Math.round(mean * 100) / 100,
        step,
      };
    }

    if (meta.top_values) {
      let options: string[];
      if (Array.isArray(meta.top_values)) {
        options = meta.top_values.map((tv) => tv.value);
      } else if (typeof meta.top_values === "object") {
        options = Object.keys(meta.top_values);
      } else {
        options = [];
      }

      if (options.length <= 6) {
        return {
          name: colName,
          label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          type: "button_group" as const,
          dtype,
          default: options[0] || "",
          options,
        };
      }
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "select" as const,
        dtype,
        default: options[0] || "",
        options,
      };
    }

    if (isLowCardinality) {
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "select" as const,
        dtype,
        default: "",
        options: [],
      };
    }

    return { name: colName, label, type: "combo" as const, dtype, default: "", options: [] };
  });
}

export default function WhatIfAnalyzerPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const modelId = params.modelId as string;

  const [features, setFeatures] = useState<Record<string, unknown>>({});
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const [isComputing, setIsComputing] = useState(false);
  const [defaultsLoaded, setDefaultsLoaded] = useState(false);

  const { data: model, isLoading: modelLoading } = useQuery({
    queryKey: ["model", modelId],
    queryFn: () => apiClient.get<ModelDetail>(`/workspaces/${slug}/models/${modelId}`),
  });

  const { data: dataset, isLoading: datasetLoading } = useQuery({
    queryKey: ["dataset", model?.training_dataset_id],
    queryFn: () => apiClient.get<DatasetDetail>(`/workspaces/${slug}/datasets/${model!.training_dataset_id}`),
    enabled: !!model?.training_dataset_id,
  });

  const featureDefs = useMemo(() => {
    if (!model || !dataset) return [];
    const defs = buildFeatureDefs(model.feature_columns || [], dataset.columns_meta || [], model.hyperparameters?.column_roles);
    // A forecasting model takes only a date: offer the dates it can forecast.
    const future = model.evaluation?.plots?.forecast?.future?.dates ?? [];
    if (!model.date_column || future.length === 0) return defs;
    const options = future.map((d) => (d.endsWith("T00:00:00") ? d.slice(0, 10) : d));
    return defs.map((f) => f.name !== model.date_column ? f : {
      ...f,
      label: "Forecast date",
      type: options.length <= 6 ? ("button_group" as const) : ("select" as const),
      default: options[0],
      options,
    });
  }, [model, dataset]);

  useEffect(() => {
    if (featureDefs.length > 0 && !defaultsLoaded) {
      const defaults: Record<string, unknown> = {};
      featureDefs.forEach((f) => {
        defaults[f.name] = f.default;
      });
      setFeatures(defaults);
      setDefaultsLoaded(true);
    }
  }, [featureDefs, defaultsLoaded]);

  const computePrediction = useCallback(async (currentFeatures: Record<string, unknown>) => {
    setIsComputing(true);
    try {
      const result = await apiClient.post<PredictionResult>(
        `/workspaces/${slug}/predictions/whatif`,
        {
          body: {
            model_id: modelId,
            features: currentFeatures,
          },
        },
      );
      setPrediction(result);
    } catch {
      setPrediction(null);
    } finally {
      setIsComputing(false);
    }
  }, [slug, modelId]);

  useEffect(() => {
    if (Object.keys(features).length === 0) return;
    const timer = setTimeout(() => computePrediction(features), 500);
    return () => clearTimeout(timer);
  }, [features, computePrediction]);

  const updateFeature = (name: string, value: unknown) => {
    setFeatures((prev) => ({ ...prev, [name]: value }));
  };

  const resetDefaults = () => {
    const defaults: Record<string, unknown> = {};
    featureDefs.forEach((f) => {
      defaults[f.name] = f.default;
    });
    setFeatures(defaults);
    toast.info("Reset to default values");
  };

  const shapContributions = useMemo(() => {
    if (prediction?.shap_explanation?.contributions) {
      return Object.entries(prediction.shap_explanation.contributions)
        .map(([feature, value]) => ({ feature, value }))
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    }
    if (model?.shap_values?.global) {
      return Object.entries(model.shap_values.global)
        .map(([feature, value]) => ({ feature, value }))
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    }
    return [];
  }, [prediction, model]);

  const isClassification = model?.task === "classification";
  const predictionLabel = prediction?.label;
  const currentPrediction = typeof prediction?.prediction === "number"
    ? prediction.prediction
    : Number(prediction?.prediction) || 0;
  const currentConfidence = prediction?.confidence;

  const insightMessage = useMemo(() => {
    if (shapContributions.length === 0) return "Adjust features to see insights.";
    const top = shapContributions[0];
    const direction = top.value > 0 ? "increases" : "decreases";
    return ` "${top.feature}" has the strongest influence — it ${direction} the prediction by ${Math.abs(top.value).toFixed(3)}.`;
  }, [shapContributions]);

  const isLoading = modelLoading || datasetLoading;

  return (
    <>
      <MobileTopBar />
      <div className="dashboard-content space-y-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <button
            onClick={() => router.push(`/w/${slug}/studio/models/${modelId}`)}
            className="hover:text-foreground transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            {model?.name ?? "Model"}
          </button>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="text-foreground">What-If Analyzer</span>
        </div>

        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              What-If Simulation
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Adjust feature values to see how predictions change in real time.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="outline" onClick={resetDefaults} disabled={isLoading}>
              <RotateCcw className="mr-2 h-4 w-4" />
              Reset
            </Button>
          </div>
        </div>

        <div className="whatif-layout-grid">
          <div className="space-y-0">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4 text-muted-foreground" />
                <h2 className="text-base font-semibold text-foreground">Features</h2>
              </div>
              <Badge variant="secondary" className="text-[10px] font-bold uppercase tracking-wider px-2 py-0 h-5">
                {featureDefs.length} Features
              </Badge>
            </div>

            {isLoading ? (
              <div className="space-y-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Card key={i}>
                    <CardContent className="p-5 space-y-3">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-full" />
                      <Skeleton className="h-3 w-24" />
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {featureDefs.map((f) => {
                  if (f.type === "slider") {
                    return (
                      <WhatIfSlider
                        key={f.name}
                        label={f.label}
                        value={Number(features[f.name] ?? f.default)}
                        min={f.min!}
                        max={f.max!}
                        step={f.step}
                        icon={<Settings className="h-4 w-4 text-muted-foreground" />}
                        onChange={(v) => updateFeature(f.name, v)}
                      />
                    );
                  }

                  if (f.type === "button_group" && f.options) {
                    return (
                      <WhatIfButtonGroup
                        key={f.name}
                        label={f.label}
                        options={f.options}
                        value={String(features[f.name] ?? f.default)}
                        icon={<Settings className="h-4 w-4 text-muted-foreground" />}
                        onChange={(v) => updateFeature(f.name, v)}
                      />
                    );
                  }

                  if (f.type === "toggle") {
                    return (
                      <div
                        key={f.name}
                        className="flex items-center justify-between rounded-xl border bg-card p-4"
                      >
                        <span className="text-sm font-semibold text-foreground">{f.label}</span>
                        <Switch
                          checked={Boolean(features[f.name] ?? f.default)}
                          onCheckedChange={(v) => updateFeature(f.name, v)}
                          aria-label={`Toggle ${f.label}`}
                        />
                      </div>
                    );
                  }

                  if (f.type === "select" && f.options && f.options.length > 0) {
                    return (
                      <div key={f.name} className="rounded-xl border bg-card p-4">
                        <span className="text-sm font-semibold text-foreground mb-3 block">{f.label}</span>
                        <select
                          value={String(features[f.name] ?? f.default)}
                          onChange={(e) => updateFeature(f.name, e.target.value)}
                          className="w-full h-10 rounded-xl border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                        >
                          {f.options.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      </div>
                    );
                  }

                  if (f.type === "text") {
                    return (
                      <div key={f.name} className="rounded-xl border bg-card p-4">
                        <label htmlFor={`wf-${f.name}`} className="text-sm font-semibold text-foreground mb-3 block">{f.label}</label>
                        <textarea
                          id={`wf-${f.name}`}
                          rows={3}
                          value={String(features[f.name] ?? f.default)}
                          onChange={(e) => updateFeature(f.name, e.target.value)}
                          placeholder="Type text; it is read as word features"
                          className="w-full rounded-xl border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                    );
                  }

                  if (f.type === "combo" || (f.type === "select" && !f.options?.length)) {
                    const listId = `wf-${f.name}-values`;
                    return (
                      <div key={f.name} className="rounded-xl border bg-card p-4">
                        <label htmlFor={`wf-${f.name}`} className="text-sm font-semibold text-foreground mb-3 block">{f.label}</label>
                        <input
                          id={`wf-${f.name}`}
                          list={f.options?.length ? listId : undefined}
                          value={String(features[f.name] ?? f.default)}
                          onChange={(e) => updateFeature(f.name, e.target.value)}
                          placeholder="Type a value"
                          className="w-full h-10 rounded-xl border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                        />
                        {!!f.options?.length && (
                          <datalist id={listId}>
                            {f.options.map((opt) => <option key={opt} value={opt} />)}
                          </datalist>
                        )}
                      </div>
                    );
                  }

                  return null;
                })}

                {featureDefs.length === 0 && !isLoading && (
                  <Card>
                    <CardContent className="p-10 text-center">
                      <p className="text-sm text-muted-foreground">No features found for this model.</p>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}
          </div>

          <div className="space-y-5">
            {isComputing && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" />
                Computing prediction...
              </div>
            )}

            <div className="grid grid-cols-1 gap-4">
              {prediction ? (
                <ModelOutputCard
                  prediction={currentPrediction}
                  confidence={currentConfidence}
                  interval={prediction?.interval}
                  task={model?.task}
                  label={predictionLabel}
                  targetColumn={model?.target_column}
                />
              ) : (
                <Card>
                  <CardContent className="p-5 text-center">
                    <p className="text-sm text-muted-foreground">
                      {isComputing ? "Computing prediction..." : "Adjust features to see the model output."}
                    </p>
                  </CardContent>
                </Card>
              )}
            </div>

            {shapContributions.length > 0 && (
              <SHAPContributionsCard contributions={shapContributions} />
            )}

            <AnalyzerInsightCard message={insightMessage} />
          </div>
        </div>
      </div>
      <MobileBottomNav slug={slug} />
    </>
  );
}
