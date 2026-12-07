"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ArrowLeft,
  Download,
  Rocket,
  GitBranch,
  BrainCircuit,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Play,
  ChevronRight,
  Key,
  BarChart3,
  ScatterChart,
  Waves,
  RefreshCw,
  AlertTriangle,
  Loader2,
  Sparkles,
  Trophy,
  Layers,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";
import { EvaluationSection, EvaluationSummaryCards } from "@/components/dashboard/model-detail/EvaluationSection";
import { FeatureImportanceChart } from "@/components/dashboard/FeatureImportanceChart";
import { ModelConfigCard } from "@/components/dashboard/ModelConfigCard";
import { TuningCard } from "@/components/dashboard/model-detail/TuningCard";
import { SHAPWaterfallChart } from "@/components/dashboard/SHAPWaterfallChart";
import { SHAPSummaryChart } from "@/components/dashboard/SHAPSummaryChart";
import { SHAPDependenceChart } from "@/components/dashboard/SHAPDependenceChart";
import { ModelServingCard } from "@/components/dashboard/ModelServingCard";
import { ScheduleSection } from "@/components/dashboard/model-detail/ScheduleSection";

export default function ModelDetailPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const slug = params.workspaceSlug as string;
  const modelId = params.modelId as string;
  const { canDeploy } = usePermissions();

  const [waterfallSample, setWaterfallSample] = useState(0);
  const [summarySamples, setSummarySamples] = useState(50);
  const [dependenceFeature, setDependenceFeature] = useState("");
  const [dependenceInteraction, setDependenceInteraction] = useState<string | null>(null);

  const {
    data: model,
    isLoading,
  } = useQuery({
    queryKey: ["model", modelId],
    queryFn: () =>
      apiClient.get<any>(`/workspaces/${slug}/models/${modelId}`),
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      if (s === "running" || s === "pending") return 3000;
      return false;
    },
  });

  const { data: globalShap } = useQuery({
    queryKey: ["shap-global", modelId],
    queryFn: () =>
      apiClient.get<any>(`/workspaces/${slug}/models/${modelId}/shap/global`),
    enabled: !!model?.model_s3_key && !(model?.shap_values?.global),
    retry: 1,
  });

  const { data: versions } = useQuery({
    queryKey: ["model-versions", modelId],
    queryFn: () =>
      apiClient.get<any[]>(`/workspaces/${slug}/models/${modelId}/versions`),
    enabled: !!model?.name,
  });

  const deployMutation = useMutation({
    mutationFn: () =>
      apiClient.post(`/workspaces/${slug}/models/${modelId}/deploy`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["model", modelId] });
      toast.success("Model deployed!");
    },
    onError: (err: any) => toast.error(err.message || "Deployment failed"),
  });

  const { data: waterfallData, isLoading: waterfallLoading, error: waterfallError, refetch: refetchWaterfall } = useQuery({
    queryKey: ["shap-waterfall", modelId, waterfallSample],
    queryFn: () =>
      apiClient.post<any>(
        `/workspaces/${slug}/models/${modelId}/shap/waterfall`,
        { body: { sample_index: waterfallSample } }
      ),
    enabled: !!model?.model_s3_key,
    retry: 1,
  });

  const { data: summaryData, isLoading: summaryLoading, error: summaryError, refetch: refetchSummary } = useQuery({
    queryKey: ["shap-summary", modelId, summarySamples],
    queryFn: () =>
      apiClient.post<any>(
        `/workspaces/${slug}/models/${modelId}/shap/summary`,
        { body: { n_samples: summarySamples } }
      ),
    enabled: !!model?.model_s3_key,
    retry: 1,
  });

  const { data: dependenceData, isLoading: dependenceLoading, error: dependenceError, refetch: refetchDependence } = useQuery({
    queryKey: ["shap-dependence", modelId, dependenceFeature, dependenceInteraction],
    queryFn: () =>
      apiClient.post<any>(
        `/workspaces/${slug}/models/${modelId}/shap/dependence`,
        {
          body: {
            feature_x: dependenceFeature,
            feature_interaction: dependenceInteraction,
            n_samples: 100,
          },
        }
      ),
    enabled: !!model?.model_s3_key && !!dependenceFeature,
    retry: 1,
  });

  const featureImportanceData = model?.feature_importance
    ? Object.entries(model.feature_importance)
        .map(([name, value]) => ({ name, value: value as number }))
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    : [];

  const shapValues = model?.shap_values?.global ? model.shap_values : globalShap;
  const shapData = shapValues?.global
    ? Object.entries(shapValues.global)
        .map(([name, value]) => ({ name, importance: value as number }))
        .sort((a, b) => b.importance - a.importance)
    : [];

  const shapSamples = shapValues?.samples ?? model?.shap_values?.samples ?? [];

  const features = model?.feature_columns ?? [];

  useEffect(() => {
    if (waterfallData) toast.success("Waterfall plot generated");
  }, [waterfallData]);

  useEffect(() => {
    if (summaryData) toast.success("Summary plot generated");
  }, [summaryData]);

  useEffect(() => {
    if (dependenceData) toast.success("Dependence plot generated");
  }, [dependenceData]);

  const statusConfig: Record<string, { icon: any; color: string; label: string }> = {
    completed: { icon: CheckCircle2, color: "text-success", label: "Completed" },
    running: { icon: Clock, color: "text-info", label: "Running" },
    failed: { icon: XCircle, color: "text-destructive", label: "Failed" },
    pending: { icon: AlertCircle, color: "text-warning", label: "Pending" },
  };
  const currentStatus = statusConfig[model?.status || "pending"];

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-4 w-64 rounded-lg bg-muted animate-pulse" />
        <div className="h-8 w-72 rounded-lg bg-muted animate-pulse" />
        <div className="grid gap-4 md:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-36 rounded-xl border bg-card animate-pulse" />
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-5">
          <div className="md:col-span-3 h-96 rounded-xl border bg-card animate-pulse" />
          <div className="md:col-span-2 space-y-4">
            <div className="h-48 rounded-xl border bg-card animate-pulse" />
            <div className="h-48 rounded-xl border bg-card animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <nav className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <button
          onClick={() => router.push(`/w/${slug}/studio/models`)}
          className="hover:text-foreground transition-smooth"
        >
          Models
        </button>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="text-foreground font-medium">{model?.name}</span>
      </nav>

      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">{model?.name}</h1>
            {model?.is_deployed && (
              <Badge variant="success" className="text-[11px] font-semibold px-2.5 py-0.5">
                <CheckCircle2 className="mr-1 h-3 w-3" />
                ACTIVE
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {model?.version ? `v${model?.version}` : ""}
            {model?.mlflow_run_id
              ? ` \u2022 ID: ${model.mlflow_run_id.slice(0, 4).toUpperCase()}-${model.mlflow_run_id.slice(4, 8).toUpperCase()}-${model.mlflow_run_id.slice(8, 12).toUpperCase()}`
              : ""}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" size="sm">
            <Download className="mr-2 h-4 w-4" />
            Export weights
          </Button>
          {!model?.is_deployed &&
            model?.status === "completed" &&
            canDeploy && (
              <Button
                size="sm"
                onClick={() => deployMutation.mutate()}
                disabled={deployMutation.isPending}
              >
                <Rocket className="mr-2 h-4 w-4" />
                {deployMutation.isPending ? "Deploying..." : "Re-deploy"}
              </Button>
            )}
        </div>
      </div>

      <div className="model-detail-stats-grid gap-4">
        <EvaluationSummaryCards evaluation={model?.evaluation} />
      </div>

      <div className="model-detail-two-col gap-4">
        <div className="space-y-0">
          <FeatureImportanceChart
            features={featureImportanceData}
            maxItems={8}
          />
        </div>
        <div className="space-y-4">
          <ModelConfigCard
            algorithm={model?.algorithm}
            task={model?.task}
            targetColumn={model?.target_column}
            framework={model?.framework}
            featureCount={model?.feature_columns?.length}
            hyperparameters={model?.hyperparameters}
            bestModelName={model?.best_model_name}
            ensembleModels={model?.ensemble_models}
            automlDetails={model?.automl_details}
          />
          <Card className="border border-border/60">
            <CardContent className="p-6 flex flex-col items-center text-center space-y-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
                <BrainCircuit className="h-6 w-6 text-primary" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold">Automate Explainer</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  AI generates insight summaries automatically
                </p>
              </div>
              <Badge
                variant="secondary"
                className="text-[10px] font-semibold tracking-wide"
              >
                BETA PREVIEW
              </Badge>
              <Button
                variant="outline"
                size="sm"
                className="w-full mt-1"
                onClick={() =>
                  router.push(`/w/${slug}/studio/models/${modelId}/whatif`)
                }
              >
                <Play className="mr-2 h-3.5 w-3.5" />
                Launch Explainer
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <Tabs defaultValue="evaluation">
        <TabsList>
          <TabsTrigger value="evaluation">
            <BarChart3 className="mr-2 h-4 w-4" />
            Evaluation
          </TabsTrigger>
          <TabsTrigger value="versions">
            <GitBranch className="mr-2 h-4 w-4" />
            Versions
          </TabsTrigger>
          <TabsTrigger value="shap">
            <BrainCircuit className="mr-2 h-4 w-4" />
            SHAP
          </TabsTrigger>
          <TabsTrigger value="deep-explain">
            <Waves className="mr-2 h-4 w-4" />
            Deep Explain
          </TabsTrigger>
          <TabsTrigger value="serving">
            <Key className="mr-2 h-4 w-4" />
            Serving
          </TabsTrigger>
          {model?.automl_details && (
            <TabsTrigger value="automl">
              <Sparkles className="mr-2 h-4 w-4" />
              AutoML
            </TabsTrigger>
          )}
          <TabsTrigger value="schedule">
            <Clock className="mr-2 h-4 w-4" />
            Schedule
          </TabsTrigger>
        </TabsList>

        <TabsContent value="evaluation" className="mt-4">
          <div className="space-y-4">
            <EvaluationSection evaluation={model?.evaluation} />
            <TuningCard tuning={model?.hyperparameters?.tuning} />
          </div>
        </TabsContent>

        <TabsContent value="versions" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {(!versions || versions.length === 0) && (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  No other versions
                </div>
              )}
              <div className="divide-y">
                {versions?.map((v: any) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between p-4 hover:bg-muted/30 cursor-pointer transition-smooth"
                    onClick={() => router.push(`/w/${slug}/studio/models/${v.id}`)}
                  >
                    <div className="flex items-center gap-4">
                      <GitBranch className="h-5 w-5 text-muted-foreground" />
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-medium">
                            {v.name} v{v.version}
                          </p>
                          {v.id === modelId && (
                            <Badge variant="secondary" className="text-xs">
                              Current
                            </Badge>
                          )}
                          {v.is_deployed && (
                            <Badge variant="success" className="text-xs">
                              Deployed
                            </Badge>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {v.algorithm} &middot; {formatDate(v.created_at)}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={
                        v.status === "completed"
                          ? "success"
                          : v.status === "failed"
                            ? "destructive"
                            : "secondary"
                      }
                    >
                      {v.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="shap" className="mt-4 space-y-4">
          {shapData.length > 0 ? (
            <>
              <FeatureImportanceChart
                title="Global SHAP Importance"
                subtitle="Mean absolute SHAP values \u2014 feature impact on model output"
                features={shapData.map((s) => ({
                  name: s.name,
                  value: s.importance,
                }))}
                maxItems={8}
              />
              {shapSamples.length > 0 && (
                <Card className="border border-border/60">
                  <div className="p-5 space-y-1">
                    <p className="text-sm font-semibold">
                      Sample SHAP Explanations
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Feature contributions for representative predictions
                    </p>
                  </div>
                  <CardContent className="pt-0 space-y-6">
                    {shapSamples.map((sample: any, idx: number) => {
                      const sampleData = Object.entries(sample.values)
                        .map(([name, value]) => ({
                          name: name.replace(/_/g, " "),
                          value: value as number,
                        }))
                        .sort(
                          (a, b) => Math.abs(b.value) - Math.abs(a.value),
                        );
                      return (
                        <div key={idx}>
                          <p className="mb-2 text-sm font-medium">
                            Example {idx + 1}
                          </p>
                          <FeatureImportanceChart
                            features={sampleData}
                            maxItems={sampleData.length}
                            title=""
                            subtitle=""
                          />
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              )}
            </>
          ) : (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                SHAP explanations not available for this model.
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="deep-explain" className="mt-4 space-y-6">
          {!model?.model_s3_key ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground space-y-2">
                <Waves className="h-8 w-8 mx-auto text-muted-foreground/50" />
                <p>Deep SHAP explanations require model artifacts.</p>
                <p className="text-xs">Wait for training to complete or retrain the model.</p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-semibold">Deep SHAP Explanations</h3>
                  <p className="text-sm text-muted-foreground">
                    Waterfall, summary, and dependence plots for detailed model interpretability
                  </p>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold flex items-center gap-2">
                      <Waves className="h-4 w-4 text-primary" />
                      Waterfall Plot
                    </h4>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-muted-foreground">Sample:</label>
                      <select
                        value={waterfallSample}
                        onChange={(e) => setWaterfallSample(Number(e.target.value))}
                        className="h-7 rounded border border-border/50 bg-muted/30 px-2 text-[11px] text-foreground"
                      >
                        {Array.from({ length: 10 }).map((_, i) => (
                          <option key={i} value={i}>Row {i + 1}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {waterfallLoading ? (
                    <div className="h-64 rounded-xl border bg-card animate-pulse flex items-center justify-center">
                      <div className="text-center space-y-2">
                        <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
                        <p className="text-xs text-muted-foreground">Computing SHAP waterfall...</p>
                      </div>
                    </div>
                  ) : waterfallError ? (
                    <Card>
                      <CardContent className="py-8 text-center space-y-2">
                        <AlertTriangle className="h-6 w-6 mx-auto text-warning" />
                        <p className="text-sm text-muted-foreground">Failed to load waterfall data</p>
                        <Button variant="outline" size="sm" onClick={() => refetchWaterfall()}>
                          <RefreshCw className="mr-1 h-3 w-3" />
                          Retry
                        </Button>
                      </CardContent>
                    </Card>
                  ) : waterfallData ? (
                    <SHAPWaterfallChart
                      base_value={waterfallData.base_value}
                      contributions={waterfallData.contributions}
                      prediction={waterfallData.prediction}
                    />
                  ) : (
                    <Card>
                      <CardContent className="py-8 text-center text-sm text-muted-foreground">
                        Click load to generate waterfall
                      </CardContent>
                    </Card>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold flex items-center gap-2">
                      <BarChart3 className="h-4 w-4 text-primary" />
                      Summary Plot
                    </h4>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-muted-foreground">Samples:</label>
                      <select
                        value={summarySamples}
                        onChange={(e) => setSummarySamples(Number(e.target.value))}
                        className="h-7 rounded border border-border/50 bg-muted/30 px-2 text-[11px] text-foreground"
                      >
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                      </select>
                    </div>
                  </div>
                  {summaryLoading ? (
                    <div className="h-64 rounded-xl border bg-card animate-pulse flex items-center justify-center">
                      <div className="text-center space-y-2">
                        <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
                        <p className="text-xs text-muted-foreground">Computing SHAP summary...</p>
                      </div>
                    </div>
                  ) : summaryError ? (
                    <Card>
                      <CardContent className="py-8 text-center space-y-2">
                        <AlertTriangle className="h-6 w-6 mx-auto text-warning" />
                        <p className="text-sm text-muted-foreground">Failed to load summary data</p>
                        <Button variant="outline" size="sm" onClick={() => refetchSummary()}>
                          <RefreshCw className="mr-1 h-3 w-3" />
                          Retry
                        </Button>
                      </CardContent>
                    </Card>
                  ) : summaryData ? (
                    <SHAPSummaryChart features={summaryData.features} maxItems={10} />
                  ) : (
                    <Card>
                      <CardContent className="py-8 text-center text-sm text-muted-foreground">
                        Click load to generate summary
                      </CardContent>
                    </Card>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="text-sm font-semibold flex items-center gap-2">
                    <ScatterChart className="h-4 w-4 text-primary" />
                    Dependence Plot
                  </h4>
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="text-[11px] text-muted-foreground">Feature X:</label>
                    <select
                      value={dependenceFeature}
                      onChange={(e) => setDependenceFeature(e.target.value)}
                      className="h-7 rounded border border-border/50 bg-muted/30 px-2 text-[11px] text-foreground"
                    >
                      <option value="">Select feature</option>
                      {features.map((f: string) => (
                        <option key={f} value={f}>{f.replace(/_/g, " ")}</option>
                      ))}
                    </select>
                    <label className="text-[11px] text-muted-foreground ml-2">Color by:</label>
                    <select
                      value={dependenceInteraction ?? ""}
                      onChange={(e) => setDependenceInteraction(e.target.value || null)}
                      className="h-7 rounded border border-border/50 bg-muted/30 px-2 text-[11px] text-foreground"
                    >
                      <option value="">None</option>
                      {features.map((f: string) => (
                        <option key={f} value={f}>{f.replace(/_/g, " ")}</option>
                      ))}
                    </select>
                  </div>
                </div>
                {dependenceLoading ? (
                  <div className="h-64 rounded-xl border bg-card animate-pulse flex items-center justify-center">
                    <div className="text-center space-y-2">
                      <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
                      <p className="text-xs text-muted-foreground">Computing dependence data...</p>
                    </div>
                  </div>
                ) : dependenceError ? (
                  <Card>
                    <CardContent className="py-8 text-center space-y-2">
                      <AlertTriangle className="h-6 w-6 mx-auto text-warning" />
                      <p className="text-sm text-muted-foreground">Failed to load dependence data</p>
                      <Button variant="outline" size="sm" onClick={() => refetchDependence()}>
                        <RefreshCw className="mr-1 h-3 w-3" />
                        Retry
                      </Button>
                    </CardContent>
                  </Card>
                ) : dependenceData ? (
                  <SHAPDependenceChart
                    feature_x={dependenceData.feature_x}
                    feature_interaction={dependenceData.feature_interaction}
                    points={dependenceData.points}
                    x_categories={dependenceData.x_categories}
                  />
                ) : (
                  <Card>
                    <CardContent className="py-12 text-center text-sm text-muted-foreground">
                      {dependenceFeature
                        ? "Loading dependence data..."
                        : "Select a feature to view dependence plot"}
                    </CardContent>
                  </Card>
                )}
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="serving" className="mt-4">
          <ModelServingCard
            modelId={modelId}
            modelName={model?.name ?? ""}
            isDeployed={model?.is_deployed ?? false}
            slug={slug}
          />
        </TabsContent>

        <TabsContent value="schedule" className="mt-4">
          <Card>
            <CardContent className="p-4">
              <ScheduleSection slug={slug} modelId={modelId} />
            </CardContent>
          </Card>
        </TabsContent>

        {model?.automl_details && (
          <TabsContent value="automl" className="mt-4 space-y-4">
            <Card>
              <CardContent className="p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Sparkles className="h-5 w-5 text-warning" />
                  <h3 className="text-base font-semibold">AutoML Summary</h3>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="space-y-1">
                    <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Engine</p>
                    <p className="text-sm font-semibold capitalize">{model.automl_details.engine}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Best Model</p>
                    <p className="text-sm font-semibold">{model.automl_details.best_model?.replace(/_/g, " ")}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Models Tried</p>
                    <p className="text-sm font-semibold">{model.automl_details.num_models_tried ?? 0}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Time Budget</p>
                    <p className="text-sm font-semibold">{model.automl_details.time_budget ?? 300}s</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {model.ensemble_models && model.ensemble_models.length > 0 && (
              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <Layers className="h-5 w-5 text-foreground" />
                    <h3 className="text-base font-semibold">Ensemble Leaderboard</h3>
                  </div>
                  <div className="space-y-1.5">
                    {model.ensemble_models.slice(0, 10).map((m: string, i: number) => (
                      <div
                        key={m}
                        className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm"
                      >
                        {i === 0 ? (
                          <Trophy className="h-4 w-4 text-warning shrink-0" />
                        ) : (
                          <span className="w-4 text-center text-muted-foreground text-xs font-medium">{i + 1}</span>
                        )}
                        <span className={i === 0 ? "font-semibold" : "text-muted-foreground"}>
                          {m.replace(/_/g, " ")}
                        </span>
                        {i === 0 && (
                          <span className="ml-auto text-[11px] font-semibold text-warning">
                            Best
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {model.automl_details.leaderboard && model.automl_details.leaderboard.length > 0 && (
              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center gap-2 mb-3">
                    <BarChart3 className="h-5 w-5 text-foreground" />
                    <h3 className="text-base font-semibold">AutoML Leaderboard</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[12px]">
                      <thead>
                        <tr className="border-b border-border/40">
                          <th className="text-left py-2 pr-4 font-medium text-muted-foreground">Model</th>
                          <th className="text-right py-2 px-4 font-medium text-muted-foreground">Score</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/20">
                        {model.automl_details.leaderboard.slice(0, 5).map((entry: any, i: number) => (
                          <tr key={i} className={i === 0 ? "bg-warning/5" : ""}>
                            <td className="py-2 pr-4">
                              <span className="font-medium">{entry.model?.replace(/_/g, " ")}</span>
                            </td>
                            <td className="text-right py-2 px-4 font-mono tabular-nums">
                              {entry.score_val != null ? entry.score_val.toFixed(4) : "\u2014"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
