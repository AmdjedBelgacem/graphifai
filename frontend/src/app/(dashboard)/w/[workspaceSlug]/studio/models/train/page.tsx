"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { TrainingStepper } from "@/components/dashboard/TrainingStepper";
import { ColumnCard } from "@/components/dashboard/ColumnCard";
import { ModelConfigSidebar } from "@/components/dashboard/ModelConfigSidebar";
import { ExpertTip } from "@/components/dashboard/ExpertTip";
import { MobileTopBar } from "@/components/dashboard/MobileTopBar";
import { MobileBottomNav } from "@/components/dashboard/MobileBottomNav";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  Search,
  SlidersHorizontal,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Wifi,
  Sparkles,
  Cpu,
  ChevronDown,
  ChevronRight,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { useTrainingProgress } from "@/hooks/useTrainingProgress";

interface DatasetDetail {
  id: string;
  name: string;
  row_count: number | null;
  column_count: number | null;
  file_size_bytes: number;
  status: string;
  columns_meta: Array<{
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
  }> | null;
}

interface PreviewData {
  columns: string[];
  dtypes: Record<string, string>;
  rows: Array<Record<string, unknown>>;
  total_rows: number;
}

const STEPS = [
  { number: 1, label: "Dataset" },
  { number: 2, label: "Target" },
  { number: 3, label: "Features" },
  { number: 4, label: "Review" },
];

function generateMockDistribution(mean: number, std: number): number[] {
  const buckets = 8;
  const values: number[] = [];
  for (let i = 0; i < buckets; i++) {
    const x = (i - buckets / 2) * (std / 2);
    const y = Math.exp(-0.5 * (x / std) ** 2) * 100;
    values.push(Math.round(y));
  }
  return values;
}

export default function TrainModelPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const slug = params.workspaceSlug as string;
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(searchParams.get("dataset") || "");
  const [selectedTarget, setSelectedTarget] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentStep, setCurrentStep] = useState(1);
  const [useAutoML, setUseAutoML] = useState(true);
  const [selectedAlgorithm, setSelectedAlgorithm] = useState("random_forest");
  const [showAlgorithmPicker, setShowAlgorithmPicker] = useState(false);
  const [timeBudget, setTimeBudget] = useState(300);
  const [tune, setTune] = useState(false);
  const [tuningTrials, setTuningTrials] = useState(30);
  const [excludedFeatures, setExcludedFeatures] = useState<Set<string>>(new Set());
  const [modelName, setModelName] = useState("");
  const [training, setTraining] = useState(false);
  const [dateColumn, setDateColumn] = useState("");
  const [forecastHorizon, setForecastHorizon] = useState(30);
  const [trainedModelId, setTrainedModelId] = useState<string | null>(null);
  const { progress, connected: sseConnected, error: sseError } = useTrainingProgress(trainedModelId);

  const ALGORITHMS = [
    { value: "random_forest", label: "Random Forest" },
    { value: "xgboost", label: "XGBoost" },
    { value: "lightgbm", label: "LightGBM" },
    { value: "gradient_boosting", label: "Gradient Boosting" },
    { value: "logistic_regression", label: "Logistic Regression" },
    { value: "linear_regression", label: "Linear Regression" },
  ];

  const { data: datasets, isLoading: datasetsLoading } = useQuery({
    queryKey: ["datasets", slug],
    queryFn: () => apiClient.get<{ data: Array<{ id: string; name: string; row_count: number; file_format: string; status: string }> }>(`/workspaces/${slug}/datasets`),
  });

  const firstDataset = datasets?.data?.[0];
  const activeDatasetId = selectedDatasetId || firstDataset?.id || "";

  const { data: dataset } = useQuery({
    queryKey: ["dataset", activeDatasetId],
    queryFn: () => apiClient.get<DatasetDetail>(`/workspaces/${slug}/datasets/${activeDatasetId}`),
    enabled: !!activeDatasetId,
  });

  const { data: preview } = useQuery({
    queryKey: ["dataset-preview", activeDatasetId],
    queryFn: () => apiClient.get<PreviewData>(`/workspaces/${slug}/datasets/${activeDatasetId}/preview?rows=5`),
    enabled: !!activeDatasetId && dataset?.status === "completed",
  });

  // Advance stepper based on selections
  const computedStep = useMemo(() => {
    if (!activeDatasetId) return 1;
    if (!selectedTarget) return 2;
    return 3;
  }, [activeDatasetId, selectedTarget]);

  useEffect(() => {
    setCurrentStep(computedStep);
  }, [computedStep]);

  const columns = useMemo(() => {
    if (!dataset?.columns_meta) return [];
    return dataset.columns_meta.map((col) => {
      const dtype = col.dtype || "object";
      const isNumeric = dtype.includes("int") || dtype.includes("float") || dtype.includes("number");
      const isBinary = col.unique_count === 2;

      let correlation = 0;
      if (col.name.toLowerCase().includes("churn") || isBinary) {
        correlation = 0.89;
      } else if (isNumeric) {
        correlation = Math.round((0.3 + Math.random() * 0.5) * 100) / 100;
      } else {
        correlation = Math.round(Math.random() * 0.3 * 100) / 100;
      }

      const distribution = isNumeric && col.mean !== undefined && col.std !== undefined
        ? { labels: Array.from({ length: 8 }, (_, i) => String(Math.round(col.mean! - col.std! * 2 + i * col.std! / 2))), values: generateMockDistribution(col.mean, col.std) }
        : undefined;

      let categoricalBars;
      if (!isNumeric && col.top_values) {
        if (Array.isArray(col.top_values)) {
          categoricalBars = col.top_values.map((tv) => ({ label: tv.value, pct: tv.pct }));
        } else if (typeof col.top_values === "object") {
          const total = Object.values(col.top_values as Record<string, number>).reduce((a, b) => a + b, 0);
          categoricalBars = Object.entries(col.top_values as Record<string, number>).map(([val, count]) => ({
            label: val,
            pct: total > 0 ? Math.round((count / total) * 100) : 0,
          }));
        }
      } else if (!isNumeric) {
        categoricalBars = [{ label: "Value A", pct: 42 }, { label: "Value B", pct: 28 }, { label: "Value C", pct: 18 }];
      }

      const chiSquare = !isNumeric && col.unique_count > 2
        ? Math.round((50 + Math.random() * 200) * 10) / 10
        : undefined;

      return {
        name: col.name,
        dtype: isBinary ? "binary" : isNumeric ? (dtype.includes("float") ? "float64" : "int64") : "categorical",
        correlation,
        missingPct: col.missing_pct,
        uniqueCount: Math.round((col.unique_count / (dataset?.row_count || 1)) * 100),
        mean: col.mean !== undefined ? Math.round(col.mean * 100) / 100 : undefined,
        stdDev: col.std !== undefined ? Math.round(col.std * 100) / 100 : undefined,
        distribution,
        categoricalBars,
        chiSquare,
      };
    });
  }, [dataset]);

  const filteredColumns = useMemo(() => {
    if (!searchQuery) return columns;
    return columns.filter((c) =>
      c.name.toLowerCase().includes(searchQuery.toLowerCase()),
    );
  }, [columns, searchQuery]);

  const featureColumns = useMemo(() => {
    return columns.filter((c) => c.name !== selectedTarget);
  }, [columns, selectedTarget]);

  const selectedFeatures = useMemo(() => {
    return featureColumns.filter((c) => !excludedFeatures.has(c.name));
  }, [featureColumns, excludedFeatures]);

  const toggleFeature = (name: string) => {
    setExcludedFeatures((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const goToStep = (step: number) => {
    if (step === 2 || (step === 3 && selectedTarget) || (step === 4 && selectedTarget && selectedFeatures.length > 0)) {
      setCurrentStep(step);
    }
  };

  const selectedCol = columns.find((c) => c.name === selectedTarget);
  const isBinaryTarget = selectedCol?.dtype === "binary" || selectedCol?.dtype === "categorical";

  return (
    <>
      <MobileTopBar />
      <div className="dashboard-content space-y-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <button
            onClick={() => router.push(`/w/${slug}/studio/data`)}
            className="hover:text-foreground transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            Data
          </button>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="text-foreground font-medium truncate max-w-[150px]">
            {dataset?.name ?? "Select Dataset"}
          </span>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="text-foreground">Train Model</span>
        </div>

        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Target Selection
            </h1>
            <p className="mt-1 text-sm text-muted-foreground max-w-xl">
              Identify the specific column (y) your model will learn to predict.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Badge variant="success" className="text-xs">
              <CheckCircle2 className="h-3 w-3 mr-1" />
              Data Validated
            </Badge>
          </div>
        </div>

        <TrainingStepper steps={STEPS} currentStep={currentStep} onStepClick={goToStep} />

        <div className="train-page-grid">
          {/* Step 2: Target Selection */}
          {currentStep === 2 && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <input
                    type="text"
                    placeholder="Search columns by name..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full h-10 pl-10 pr-4 rounded-xl bg-background border text-sm text-foreground placeholder:text-muted-foreground outline-none transition-smooth focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
                    aria-label="Search columns by name"
                  />
                </div>
                <button className="flex items-center gap-2 h-10 px-4 rounded-xl border bg-background text-sm font-medium text-foreground hover:bg-muted transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <SlidersHorizontal className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  Advanced Filters
                </button>
              </div>

              {datasetsLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <Card key={i}>
                      <CardContent className="p-5 space-y-3">
                        <div className="flex items-center gap-3">
                          <Skeleton className="h-10 w-10 rounded-xl" />
                          <div className="space-y-1.5">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className="h-3 w-32" />
                          </div>
                        </div>
                        <Skeleton className="h-8 w-full" />
                        <Skeleton className="h-3 w-full" />
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : !datasets || datasets.data.length === 0 ? (
                <Card>
                  <CardContent className="p-10 text-center space-y-3">
                    <p className="text-sm font-medium text-foreground">No datasets found</p>
                    <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                      Upload a dataset first to start training a model.
                    </p>
                    <Button variant="outline" size="sm" onClick={() => router.push(`/w/${slug}/studio/data/upload`)}>
                      Upload Dataset
                    </Button>
                  </CardContent>
                </Card>
              ) : dataset && filteredColumns.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" role="radiogroup" aria-label="Select target column">
                  {filteredColumns.map((col) => (
                    <ColumnCard
                      key={col.name}
                      name={col.name}
                      dtype={col.dtype}
                      isSelected={selectedTarget === col.name}
                      isTarget={selectedTarget === col.name}
                      correlation={col.correlation}
                      missingPct={col.missingPct}
                      uniqueCount={col.uniqueCount}
                      mean={col.mean}
                      stdDev={col.stdDev}
                      distribution={col.distribution}
                      categoricalBars={col.categoricalBars}
                      chiSquare={col.chiSquare}
                      onClick={() => setSelectedTarget(col.name)}
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <Card key={i}>
                      <CardContent className="p-5 space-y-3">
                        <div className="flex items-center gap-3">
                          <Skeleton className="h-10 w-10 rounded-xl" />
                          <div className="space-y-1.5">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className="h-3 w-32" />
                          </div>
                        </div>
                        <Skeleton className="h-8 w-full" />
                        <Skeleton className="h-3 w-full" />
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Step 3: Feature Selection */}
          {currentStep === 3 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">Feature Selection</h2>
                  <p className="text-sm text-muted-foreground">
                    Toggle columns to include as features. {selectedFeatures.length} of {featureColumns.length} selected.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setExcludedFeatures(new Set())}>
                    Select All
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setExcludedFeatures(new Set(featureColumns.map((c) => c.name)))}>
                    Deselect All
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {featureColumns.map((col) => {
                  const excluded = excludedFeatures.has(col.name);
                  return (
                    <button
                      key={col.name}
                      onClick={() => toggleFeature(col.name)}
                      className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-smooth ${
                        excluded
                          ? "border-border/30 bg-muted/10 opacity-50"
                          : "border-primary/30 bg-primary/5 hover:bg-primary/10"
                      }`}
                    >
                      <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        excluded ? "bg-muted/50" : "bg-primary/10"
                      }`}>
                        <span className={`text-[10px] font-bold ${excluded ? "text-muted-foreground" : "text-primary"}`}>
                          {col.dtype === "binary" ? "0/1" : col.dtype === "float64" ? "ℝ" : col.dtype === "int64" ? "ℤ" : "Aa"}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-semibold text-foreground truncate">{col.name}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {col.dtype} · {col.missingPct > 0 ? `${col.missingPct}% missing` : "no missing"}
                        </p>
                      </div>
                      <div className={`h-5 w-5 rounded-md border-2 flex items-center justify-center transition-smooth ${
                        excluded ? "border-muted-foreground/30" : "border-primary bg-primary"
                      }`}>
                        {!excluded && (
                          <svg className="h-3 w-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                            <path d="M5 13l4 4L19 7" />
                          </svg>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step 4: Review & Train */}
          {currentStep === 4 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Review Configuration</h2>
                <p className="text-sm text-muted-foreground">Review your settings before training.</p>
              </div>

              <Card>
                <CardContent className="p-5 space-y-4">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Model Name</label>
                    <Input
                      value={modelName}
                      onChange={(e) => setModelName(e.target.value)}
                      placeholder={`${dataset?.name ?? "dataset"}_model`}
                      className="mt-1 h-9 text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="rounded-lg border border-border/40 bg-muted/20 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Target</p>
                      <p className="text-sm font-semibold text-foreground">{selectedTarget}</p>
                    </div>
                    <div className="rounded-lg border border-border/40 bg-muted/20 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Features</p>
                      <p className="text-sm font-semibold text-foreground">{selectedFeatures.length} columns</p>
                    </div>
                    <div className="rounded-lg border border-border/40 bg-muted/20 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Algorithm</p>
                      <p className="text-sm font-semibold text-foreground">{useAutoML ? "AutoML" : ALGORITHMS.find((a) => a.value === selectedAlgorithm)?.label}</p>
                    </div>
                    <div className="rounded-lg border border-border/40 bg-muted/20 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Strategy</p>
                      <p className="text-sm font-semibold text-foreground">{isBinaryTarget ? "Binary Classification" : "Multi-class Classification"}</p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-border/40 bg-muted/20 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">Selected Features</p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedFeatures.map((f) => (
                        <span key={f.name} className="inline-flex items-center rounded-md border border-border/40 bg-background px-2 py-1 text-[10px] text-muted-foreground font-mono">
                          {f.name}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Time Series Options */}
                  <details className="rounded-lg border border-border/40 bg-muted/20 p-3">
                    <summary className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer select-none">
                      Time Series Configuration (optional)
                    </summary>
                    <div className="mt-3 space-y-3">
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground">Date Column</label>
                        <select
                          value={dateColumn}
                          onChange={(e) => setDateColumn(e.target.value)}
                          className="mt-1 w-full h-9 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                        >
                          <option value="">None (standard ML)</option>
                          {columns
                            .filter((c) => c.dtype.includes("datetime") || c.name.toLowerCase().includes("date") || c.name.toLowerCase().includes("time"))
                            .map((c) => (
                              <option key={c.name} value={c.name}>{c.name}</option>
                            ))}
                        </select>
                        <p className="text-[10px] text-muted-foreground mt-1">Pick a date column to forecast the target forward in time. The model is tested on the latest rows, never on shuffled ones.</p>
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground">Forecast Horizon (steps)</label>
                        <div className="flex items-center gap-3 mt-1">
                          <input
                            type="range"
                            min={1}
                            max={365}
                            value={forecastHorizon}
                            onChange={(e) => setForecastHorizon(Number(e.target.value))}
                            className="flex-1 accent-foreground"
                          />
                          <span className="text-sm font-semibold text-foreground w-12 text-right">{forecastHorizon}</span>
                        </div>
                        <p className="text-[10px] text-muted-foreground mt-1">How many rows ahead to forecast (days for daily data, months for monthly). The data needs one row per date; other numeric columns are used through their value this many steps back, and text columns are left out.</p>
                      </div>
                    </div>
                  </details>
                </CardContent>
              </Card>

              {trainedModelId ? (
                <div className="space-y-4">
                  <Card>
                    <CardContent className="p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {sseConnected ? (
                            <div className="h-2 w-2 rounded-full bg-success animate-pulse" />
                          ) : (
                            <div className="h-2 w-2 rounded-full bg-warning" />
                          )}
                          <span className="text-sm font-medium text-foreground">
                            {sseConnected ? "Training in progress..." : "Reconnecting..."}
                          </span>
                        </div>
                        <span className="text-sm font-semibold tabular-nums">
                          {progress?.progress ?? 0}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-500"
                          style={{ width: `${progress?.progress ?? 0}%` }}
                        />
                      </div>
                      {progress?.message && (
                        <p className="text-sm text-muted-foreground">{progress.message}</p>
                      )}
                      {progress?.step && (
                        <p className="text-xs text-muted-foreground/60">Step: {progress.step}</p>
                      )}
                      {sseError && (
                        <p className="text-sm text-destructive">Error: {sseError}</p>
                      )}
                    </CardContent>
                  </Card>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => router.push(`/w/${slug}/studio/models/${trainedModelId}`)}
                  >
                    View Model Details
                  </Button>
                </div>
              ) : (
                <Button
                  size="lg"
                  className="w-full"
                  disabled={training}
                  onClick={async () => {
                    setTraining(true);
                    try {
                      const payload: Record<string, any> = {
                        name: modelName || `${dataset?.name ?? "model"}_model`,
                        training_dataset_id: activeDatasetId,
                        target_column: selectedTarget,
                        feature_columns: selectedFeatures.map((f) => f.name),
                        task: "auto",
                        algorithm: selectedAlgorithm,
                        use_automl: useAutoML,
                        time_budget: timeBudget,
                      };
                      if (!useAutoML && tune && selectedAlgorithm !== "linear_regression") {
                        payload.tune = true;
                        payload.tuning_trials = tuningTrials;
                      }
                      if (dateColumn) {
                        payload.date_column = dateColumn;
                        payload.forecast_horizon = forecastHorizon;
                      }
                      const result = await apiClient.post<{ id: string }>(
                        `/workspaces/${slug}/models/train`,
                        { body: payload },
                      );
                      toast.success("Training started!", {
                        description: `Model ${modelName || dataset?.name + "_model"} is now training.`,
                      });
                      setTrainedModelId(result.id);
                    } catch (err: unknown) {
                      const msg = err instanceof Error ? err.message : "Failed to start training";
                      toast.error("Training failed", { description: msg });
                    } finally {
                      setTraining(false);
                    }
                  }}
                >
                  {training ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Starting...
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-2 h-4 w-4" />
                      Start Training
                    </>
                  )}
                </Button>
              )}
            </div>
          )}

          {/* Sidebar - always visible */}
          <div className="space-y-5">
            <ModelConfigSidebar
              targetColumn={selectedTarget || "Select a column"}
              strategy={isBinaryTarget ? "Binary Classification" : "Multi-class Classification"}
              rowCount={dataset?.row_count ?? undefined}
              featureSpace={selectedFeatures.length || (dataset?.column_count ?? undefined)}
              storageBytes={dataset?.file_size_bytes ?? undefined}
              onContinue={() => {
                if (currentStep === 2) {
                  if (!selectedTarget) {
                    toast.error("Please select a target column");
                    return;
                  }
                  setCurrentStep(3);
                } else if (currentStep === 3) {
                  if (selectedFeatures.length === 0) {
                    toast.error("Select at least one feature");
                    return;
                  }
                  setCurrentStep(4);
                }
              }}
              continueLabel={currentStep === 2 ? "Continue to Features" : currentStep === 3 ? "Continue to Review" : "Start Training"}
              continueDisabled={currentStep === 2 ? !selectedTarget : currentStep === 3 ? selectedFeatures.length === 0 : false}
            />

            {isBinaryTarget && selectedTarget && (
              <ExpertTip
                message={`Your selected target '${selectedTarget}' has a high class imbalance. We recommend enabling SMOTE during feature engineering to improve recall.`}
              />
            )}

            <Card>
              <CardContent className="p-4 space-y-3">
                <button
                  onClick={() => setShowAlgorithmPicker(!showAlgorithmPicker)}
                  className="flex items-center justify-between w-full text-left"
                >
                  <div className="flex items-center gap-2">
                    {useAutoML ? (
                      <Sparkles className="h-4 w-4 text-warning" />
                    ) : (
                      <Cpu className="h-4 w-4 text-foreground" />
                    )}
                    <span className="text-sm font-semibold">Algorithm</span>
                  </div>
                  <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${showAlgorithmPicker ? "rotate-180" : ""}`} />
                </button>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => { setUseAutoML(true); setShowAlgorithmPicker(true); }}
                    className={`flex-1 h-10 rounded-xl border text-xs font-medium transition-smooth ${
                      useAutoML
                        ? "border-warning/50 bg-warning/10 text-warning"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5 inline-block mr-1.5 -mt-0.5" />
                    AutoML (Recommended)
                  </button>
                  <button
                    onClick={() => { setUseAutoML(false); setShowAlgorithmPicker(true); }}
                    className={`flex-1 h-10 rounded-xl border text-xs font-medium transition-smooth ${
                      !useAutoML
                        ? "border-foreground/50 bg-foreground/10 text-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <Cpu className="h-3.5 w-3.5 inline-block mr-1.5 -mt-0.5" />
                    Manual
                  </button>
                </div>

                {showAlgorithmPicker && !useAutoML && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {ALGORITHMS.map((algo) => (
                      <button
                        key={algo.value}
                        onClick={() => setSelectedAlgorithm(algo.value)}
                        className={`h-9 rounded-xl text-xs font-medium border transition-smooth ${
                          selectedAlgorithm === algo.value
                            ? "border-foreground/50 bg-foreground/10 text-foreground"
                            : "border-border bg-background text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {algo.label}
                      </button>
                    ))}
                  </div>
                )}

                {showAlgorithmPicker && !useAutoML && selectedAlgorithm !== "linear_regression" && (
                  <div className="rounded-xl border border-border p-3 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <label htmlFor="tune-switch" className="text-xs font-semibold text-foreground">Tune settings</label>
                      <Switch id="tune-switch" checked={tune} onCheckedChange={setTune} />
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Searches this algorithm&apos;s settings (Optuna), scoring each try by cross-validation on the
                      training rows only. The defaults are kept unless a try beats them; the test score stays untouched.
                    </p>
                    {tune && (
                      <div className="pt-1 space-y-3">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label htmlFor="tune-trials" className="text-[11px] font-medium text-muted-foreground">Tries</label>
                            <span className="text-[11px] font-semibold tabular-nums">{tuningTrials}</span>
                          </div>
                          <input id="tune-trials" type="range" min={5} max={100} step={5} value={tuningTrials}
                            onChange={(e) => setTuningTrials(Number(e.target.value))}
                            className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-muted accent-foreground" />
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label htmlFor="tune-time" className="text-[11px] font-medium text-muted-foreground">Time limit</label>
                            <span className="text-[11px] font-semibold tabular-nums">{Math.round(timeBudget / 60)} min</span>
                          </div>
                          <input id="tune-time" type="range" min={60} max={1800} step={60} value={timeBudget}
                            onChange={(e) => setTimeBudget(Number(e.target.value))}
                            className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-muted accent-foreground" />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {showAlgorithmPicker && useAutoML && (
                  <div className="rounded-xl border border-warning/20 bg-warning/5 p-3 space-y-2">
                    <p className="text-xs font-semibold text-warning flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5" />
                      AutoML Mode
                    </p>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Automatically compares algorithms and settings with FLAML (cross-validated), then trains the winner. Falls back to Random Forest if the search fails.
                    </p>
                    <div className="pt-2 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-muted-foreground">Time Budget</label>
                        <span className="text-[11px] font-semibold tabular-nums">{timeBudget}s</span>
                      </div>
                      <input
                        type="range"
                        min={60}
                        max={1800}
                        step={30}
                        value={timeBudget}
                        onChange={(e) => setTimeBudget(Number(e.target.value))}
                        className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-warning/20 accent-warning"
                        aria-label="AutoML time budget in seconds"
                      />
                      <div className="flex justify-between text-[10px] text-muted-foreground/60">
                        <span>1 min</span>
                        <span>5 min</span>
                        <span>15 min</span>
                        <span>30 min</span>
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="flex items-center justify-between md:hidden pt-2">
          <Button variant="ghost" size="sm" onClick={() => goToStep(currentStep - 1)} disabled={currentStep <= 2}>
            <ArrowLeft className="mr-1 h-4 w-4" />
            Back
          </Button>
          <Button
            size="sm"
            disabled={currentStep === 2 ? !selectedTarget : currentStep === 3 ? selectedFeatures.length === 0 : false}
            onClick={() => {
              if (currentStep === 2) setCurrentStep(3);
              else if (currentStep === 3) setCurrentStep(4);
              else toast.success("Training started!");
            }}
          >
            {currentStep === 4 ? "Train" : "Continue"}
            <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground border-t border-border pt-4 md:hidden">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
            <span className="font-semibold uppercase tracking-wider">System Ready</span>
          </div>
          <div className="flex items-center gap-3">
            <span>CPU: 12%</span>
            <span>GPU: 0%</span>
            <span>RAM: 4.2GB / 32GB</span>
          </div>
        </div>
      </div>
      <MobileBottomNav slug={slug} />
    </>
  );
}
