"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Activity, BarChart3, BrainCircuit, CalendarClock, GitBranch, Key, Loader2, Play, Radio, RefreshCw, Rocket, Trophy,
} from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusLabel } from "@/components/dashboard/StatusLabel";
import {
  MainPane, InspectorSection, Properties, Section, Group, GroupRow, Metric, MetricStrip, Notice, EmptyState,
  Field, NativeSelect, Table, Th, Td,
} from "@/components/workbench";
import {
  ChartGroup, EvaluationSection, EvaluationSummary, PrimaryScore,
} from "@/components/dashboard/model-detail/EvaluationSection";
import { TuningSection } from "@/components/dashboard/model-detail/TuningCard";
import { MonitoringSection } from "@/components/dashboard/model-detail/MonitoringSection";
import { ScheduleSection } from "@/components/dashboard/model-detail/ScheduleSection";
import { VersionsList, type ModelVersion } from "@/components/dashboard/model-detail/VersionsList";
import { algoName } from "@/components/dashboard/model-detail/algorithms";
import { FeatureImportanceChart } from "@/components/dashboard/FeatureImportanceChart";
import { ModelConfig } from "@/components/dashboard/ModelConfigCard";
import { ModelServing } from "@/components/dashboard/ModelServingCard";
import { SHAPWaterfallChart } from "@/components/dashboard/SHAPWaterfallChart";
import { SHAPSummaryChart } from "@/components/dashboard/SHAPSummaryChart";
import { SHAPDependenceChart } from "@/components/dashboard/SHAPDependenceChart";

/** Loading / failed / empty states around one on-demand SHAP chart. */
function ShapBlock({
  loading, error, onRetry, loadingText, errorText, emptyText, children,
}: {
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  loadingText: string;
  errorText: string;
  emptyText: string;
  children: React.ReactNode | null;
}) {
  if (loading) {
    return (
      <Group>
        <div className="flex h-56 flex-col items-center justify-center gap-2 text-subhead text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          {loadingText}
        </div>
      </Group>
    );
  }
  if (error) {
    return (
      <Notice
        tone="warning"
        title={errorText}
        action={
          <Button variant="secondary" size="sm" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        }
      />
    );
  }
  if (children) return <>{children}</>;
  return (
    <Group>
      <EmptyState className="py-10" title={emptyText} />
    </Group>
  );
}

export default function ModelDetailPage() {
  const params = useParams();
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

  const { data: versions, isLoading: versionsLoading } = useQuery({
    queryKey: ["model-versions", modelId],
    queryFn: () =>
      apiClient.get<ModelVersion[]>(`/workspaces/${slug}/models/${modelId}/versions`),
    enabled: !!model?.name,
  });

  const deployMutation = useMutation({
    mutationFn: () =>
      apiClient.post(`/workspaces/${slug}/models/${modelId}/deploy`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["model", modelId] });
      queryClient.invalidateQueries({ queryKey: ["models", slug] });
      queryClient.invalidateQueries({ queryKey: ["model-versions", modelId] });
      queryClient.invalidateQueries({ queryKey: ["monitoring", slug, modelId] });
      toast.success("Model deployed!");
    },
    onError: (err: any) => toast.error(err.message || "Deployment failed"),
  });

  const undeployMutation = useMutation({
    mutationFn: () =>
      apiClient.post(`/workspaces/${slug}/models/${modelId}/undeploy`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["model", modelId] });
      queryClient.invalidateQueries({ queryKey: ["models", slug] });
      queryClient.invalidateQueries({ queryKey: ["model-versions", modelId] });
      queryClient.invalidateQueries({ queryKey: ["monitoring", slug, modelId] });
      toast.success("Model undeployed");
    },
    onError: (err: any) => toast.error(err.message || "Could not undeploy the model"),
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

  const features: string[] = model?.feature_columns ?? [];

  if (isLoading) {
    return (
      <div className="flex h-full flex-1 flex-col gap-4 bg-card p-7">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-5 w-96" />
        <Skeleton className="mt-6 h-24 w-full rounded-[12px]" />
        <Skeleton className="h-[40dvh] w-full rounded-[12px]" />
      </div>
    );
  }

  const base = `/w/${slug}/studio`;
  const training = model?.status === "running" || model?.status === "pending";
  const completed = model?.status === "completed";
  const automl = model?.automl_details;

  const deployButton = !model?.is_deployed && completed && canDeploy ? (
    <Button size="sm" variant="primary" data-tour="model-deploy" onClick={() => deployMutation.mutate()} disabled={deployMutation.isPending}>
      {deployMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
      {deployMutation.isPending ? "Deploying…" : "Deploy"}
    </Button>
  ) : null;

  const inspector = (
    <>
      <InspectorSection title="Score" tour="model-score">
        {completed ? (
          <PrimaryScore evaluation={model?.evaluation} />
        ) : (
          <p className="text-subhead text-muted-foreground">
            {model?.status === "failed" ? "No score: training failed." : "Appears when training finishes."}
          </p>
        )}
      </InspectorSection>
      <InspectorSection title="Model" tour="model-facts">
        <Properties
          items={[
            { label: "Algorithm", value: algoName(model?.algorithm) },
            { label: "Task", value: <span className="capitalize">{model?.task ?? "—"}</span> },
            { label: "Target", value: model?.target_column ?? "—" },
            {
              label: "Dataset",
              value: model?.training_dataset_id ? (
                <Link href={`${base}/data/${model.training_dataset_id}`} className="text-link hover:underline">Open the training data</Link>
              ) : "—",
            },
            { label: "Version", value: model?.version ? <Link href={`${base}/models/${modelId}/versions`} className="text-link hover:underline">v{model.version}</Link> : "—" },
            { label: "Trained", value: formatDate(model?.created_at) },
            {
              label: "Live",
              value: model?.is_deployed ? (
                <span className="inline-flex items-center gap-1 font-medium text-success"><Radio className="h-3.5 w-3.5" aria-hidden />Serving</span>
              ) : (
                <span className="text-muted-foreground">Not deployed</span>
              ),
            },
          ]}
        />
      </InspectorSection>
      <InspectorSection title="Training" tour="model-training">
        <ModelConfig
          algorithm={model?.algorithm}
          framework={model?.framework}
          featureCount={model?.feature_columns?.length}
          hyperparameters={model?.hyperparameters}
          bestModelName={model?.best_model_name}
          ensembleModels={model?.ensemble_models}
          automlDetails={model?.automl_details}
        />
      </InspectorSection>
      <InspectorSection title="Top features" tour="model-top-features">
        <FeatureImportanceChart compact features={featureImportanceData} maxItems={5} />
      </InspectorSection>
    </>
  );

  return (
    <Tabs defaultValue="performance" className="flex h-full min-h-0 min-w-0 flex-1">
      <MainPane
        title={model?.name ?? "Model"}
        meta={
          <>
            <StatusLabel status={model?.is_deployed ? "deployed" : model?.status} label={model?.is_deployed ? "Live" : undefined} />
            {model?.version ? <span className="tabular-nums">Version {model.version}</span> : null}
            <span>
              {[algoName(model?.algorithm), model?.task, model?.target_column && `predicts ${model.target_column}`]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </>
        }
        back={{ href: `${base}/models`, label: "Models" }}
        actions={
          <>
            {completed && (
              <Button size="sm" variant="secondary" asChild data-tour="model-try">
                <Link href={`${base}/models/${modelId}/whatif`}>
                  <Play className="h-3.5 w-3.5" />
                  Try it
                </Link>
              </Button>
            )}
            {deployButton}
            {model?.is_deployed && canDeploy && (
              <Button size="sm" variant="secondary" data-tour="model-undeploy" onClick={() => {
                  if (confirm("Undeploy this model? Its serving endpoint stops answering until a version is deployed again.")) {
                    undeployMutation.mutate();
                  }
                }} disabled={undeployMutation.isPending}>
                {undeployMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {undeployMutation.isPending ? "Undeploying…" : "Undeploy"}
              </Button>
            )}
          </>
        }
        tabs={
          <TabsList>
            <TabsTrigger value="performance"><BarChart3 className="h-3.5 w-3.5" />Performance</TabsTrigger>
            <TabsTrigger value="explain"><BrainCircuit className="h-3.5 w-3.5" />Explain</TabsTrigger>
            <TabsTrigger value="deploy"><Key className="h-3.5 w-3.5" />Deploy</TabsTrigger>
            <TabsTrigger value="monitoring"><Activity className="h-3.5 w-3.5" />Monitoring</TabsTrigger>
            <TabsTrigger value="schedule"><CalendarClock className="h-3.5 w-3.5" />Schedule</TabsTrigger>
            <TabsTrigger value="versions"><GitBranch className="h-3.5 w-3.5" />Versions</TabsTrigger>
          </TabsList>
        }
        inspector={inspector}
      >
        {training && (
          <Notice tone="info" icon={Loader2} title="Training…" className="[&>svg]:animate-spin" tour="model-training-notice">
            Scores, explanations and serving appear here when it finishes.
          </Notice>
        )}
        {model?.status === "failed" && (
          <Notice tone="destructive" title="Training failed" tour="model-failed-notice">
            This version has no scores or model file. Train it again from the training page.
          </Notice>
        )}

        <TabsContent value="performance" className="space-y-8">
          {completed && <EvaluationSummary evaluation={model?.evaluation} />}
          {model?.evaluation && <EvaluationSection evaluation={model.evaluation} />}
          <TuningSection tuning={model?.hyperparameters?.tuning} />

          {automl && (
            <Section tour="model-automl" title="How AutoML chose" description="The search that picked this model's algorithm and settings.">
              <MetricStrip>
                <Metric label="Engine" value={<span className="capitalize">{automl.engine}</span>} />
                <Metric label="Best model" value={<span className="capitalize">{automl.best_model?.replace(/_/g, " ") ?? "—"}</span>} />
                <Metric label="Models tried" value={automl.num_models_tried ?? 0} />
                <Metric label="Time budget" value={`${automl.time_budget ?? 300}s`} />
              </MetricStrip>

              {model.ensemble_models && model.ensemble_models.length > 0 && (
                <ChartGroup title="Ensemble leaderboard" note="The models the search kept, best first." flush>
                  <div className="divide-y divide-separator hairline-t">
                  {model.ensemble_models.slice(0, 10).map((m: string, i: number) => (
                    <GroupRow
                      key={m}
                      leading={i === 0 ? <Trophy className="h-4 w-4 text-primary" aria-hidden /> : <span className="inline-block w-4 text-center text-subhead tabular-nums">{i + 1}</span>}
                      title={<span className={i === 0 ? "font-semibold capitalize" : "capitalize"}>{m.replace(/_/g, " ")}</span>}
                      trailing={i === 0 ? <span className="font-medium text-primary">Best</span> : undefined}
                    />
                  ))}
                  </div>
                </ChartGroup>
              )}

              {automl.leaderboard && automl.leaderboard.length > 0 && (
                <ChartGroup title="AutoML leaderboard" note="Top five candidates by validation score." flush>
                  <Table>
                    <thead>
                      <tr>
                        <Th>Model</Th>
                        <Th align="right">Score</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {automl.leaderboard.slice(0, 5).map((entry: any, i: number) => (
                        <tr key={i} className={i === 0 ? "bg-primary/[0.05]" : undefined}>
                          <Td className="font-medium capitalize">
                            {entry.model?.replace(/_/g, " ")}
                            {i === 0 && <span className="ml-2 text-subhead font-normal text-primary">Best</span>}
                          </Td>
                          <Td align="right">{entry.score_val != null ? entry.score_val.toFixed(4) : "—"}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </ChartGroup>
              )}
            </Section>
          )}
        </TabsContent>

        <TabsContent value="explain" className="space-y-8">
          <Section tour="model-importance" title="What drives the model" description="Average impact of each column on a prediction.">
            <FeatureImportanceChart features={featureImportanceData} maxItems={12} />
          </Section>

          <Section tour="model-shap" title="Feature effects (SHAP)" description="Average size of each column's effect on a prediction.">
            {shapData.length > 0 ? (
              <FeatureImportanceChart
                label="Global SHAP importance"
                features={shapData.map((s) => ({ name: s.name, value: s.importance }))}
                maxItems={8}
              />
            ) : (
              <Group>
                <EmptyState className="py-10" title="SHAP explanations not available for this model" />
              </Group>
            )}
          </Section>

          {shapData.length > 0 && shapSamples.length > 0 && (
            <Section tour="model-samples" title="Sample explanations" description="Feature contributions for representative predictions.">
              <div className="grid gap-4 @3xl:grid-cols-2">
                {shapSamples.map((sample: any, idx: number) => {
                  const sampleData = Object.entries(sample.values)
                    .map(([name, value]) => ({
                      name: name.replace(/_/g, " "),
                      value: value as number,
                    }))
                    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
                  return (
                    <div key={idx} className="space-y-2">
                      <p className="text-callout font-medium text-foreground">Example {idx + 1}</p>
                      <FeatureImportanceChart label={`Example ${idx + 1}`} features={sampleData} maxItems={sampleData.length} />
                    </div>
                  );
                })}
              </div>
            </Section>
          )}

          {!model?.model_s3_key ? (
            <Section title="Deeper explanations" tour="model-deeper-missing">
              <Notice tone="info" title="Deep SHAP explanations need the model file">
                Wait for training to complete or retrain the model.
              </Notice>
            </Section>
          ) : (
            <>
              <Section
                tour="model-waterfall"
                title="One prediction, step by step"
                description="How each column pushes one row's prediction away from the base value."
                actions={
                  <NativeSelect
                    data-tour="model-waterfall-row"
                    aria-label="Row to explain"
                    className="h-8 w-auto"
                    value={waterfallSample}
                    onChange={(e) => setWaterfallSample(Number(e.target.value))}
                  >
                    {Array.from({ length: 10 }).map((_, i) => (
                      <option key={i} value={i}>Row {i + 1}</option>
                    ))}
                  </NativeSelect>
                }
              >
                <ShapBlock
                  loading={waterfallLoading}
                  error={waterfallError}
                  onRetry={() => refetchWaterfall()}
                  loadingText="Computing SHAP waterfall…"
                  errorText="Failed to load waterfall data"
                  emptyText="No waterfall for this row yet"
                >
                  {waterfallData ? (
                    <SHAPWaterfallChart
                      base_value={waterfallData.base_value}
                      contributions={waterfallData.contributions}
                      prediction={waterfallData.prediction}
                    />
                  ) : null}
                </ShapBlock>
              </Section>

              <Section
                tour="model-beeswarm"
                title="Effects across rows"
                description="Each column's average effect, and one dot per sampled row."
                actions={
                  <NativeSelect
                    aria-label="Rows to sample"
                    className="h-8 w-auto"
                    value={summarySamples}
                    onChange={(e) => setSummarySamples(Number(e.target.value))}
                  >
                    <option value={25}>25 rows</option>
                    <option value={50}>50 rows</option>
                    <option value={100}>100 rows</option>
                  </NativeSelect>
                }
              >
                <ShapBlock
                  loading={summaryLoading}
                  error={summaryError}
                  onRetry={() => refetchSummary()}
                  loadingText="Computing SHAP summary…"
                  errorText="Failed to load summary data"
                  emptyText="No summary yet"
                >
                  {summaryData ? <SHAPSummaryChart features={summaryData.features} maxItems={10} /> : null}
                </ShapBlock>
              </Section>

              <Section tour="model-dependence" title="Dependence" description="How one column's value changes its effect, optionally coloured by a second column.">
                <div className="grid max-w-xl gap-3 @xl:grid-cols-2">
                  <Field label="Column" htmlFor="dep-x">
                    <NativeSelect id="dep-x" data-tour="model-dependence-column" value={dependenceFeature} onChange={(e) => setDependenceFeature(e.target.value)}>
                      <option value="">Select feature</option>
                      {features.map((f: string) => (
                        <option key={f} value={f}>{f.replace(/_/g, " ")}</option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label="Colour by" htmlFor="dep-colour">
                    <NativeSelect
                      id="dep-colour"
                      value={dependenceInteraction ?? ""}
                      onChange={(e) => setDependenceInteraction(e.target.value || null)}
                    >
                      <option value="">None</option>
                      {features.map((f: string) => (
                        <option key={f} value={f}>{f.replace(/_/g, " ")}</option>
                      ))}
                    </NativeSelect>
                  </Field>
                </div>
                <ShapBlock
                  loading={dependenceLoading && !!dependenceFeature}
                  error={dependenceError}
                  onRetry={() => refetchDependence()}
                  loadingText="Computing dependence data…"
                  errorText="Failed to load dependence data"
                  emptyText={dependenceFeature ? "Loading dependence data…" : "Select a feature to view dependence plot"}
                >
                  {dependenceData ? (
                    <SHAPDependenceChart
                      feature_x={dependenceData.feature_x}
                      feature_interaction={dependenceData.feature_interaction}
                      points={dependenceData.points}
                      x_categories={dependenceData.x_categories}
                    />
                  ) : null}
                </ShapBlock>
              </Section>
            </>
          )}
        </TabsContent>

        <TabsContent value="deploy" className="space-y-8">
          <ModelServing
            modelId={modelId}
            modelName={model?.name ?? ""}
            isDeployed={model?.is_deployed ?? false}
            slug={slug}
            deployAction={deployButton}
          />
        </TabsContent>

        <TabsContent value="monitoring" className="space-y-8">
          <MonitoringSection slug={slug} modelId={modelId} />
        </TabsContent>

        <TabsContent value="schedule" className="space-y-8">
          <ScheduleSection slug={slug} modelId={modelId} />
        </TabsContent>

        <TabsContent value="versions" className="space-y-8">
          <Section
            tour="model-versions"
            title="Versions"
            description="Every training run under this name. Only one version serves predictions at a time."
            actions={
              <Button size="sm" variant="ghost" asChild data-tour="model-version-history">
                <Link href={`${base}/models/${modelId}/versions`}>Open version history</Link>
              </Button>
            }
          >
            <VersionsList slug={slug} modelId={modelId} versions={versions} isLoading={versionsLoading && !!model?.name} />
          </Section>
        </TabsContent>
      </MainPane>
    </Tabs>
  );
}
