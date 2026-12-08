"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { ChevronRight, Database, FlaskConical, Loader2, Plus, Upload, Users } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { useAuthStore } from "@/stores/authStore";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusLabel, primaryMetric } from "@/components/dashboard/StatusLabel";
import {
  MainPane,
  Section,
  Group,
  Metric,
  MetricStrip,
  Notice,
  EmptyState,
  Table,
  Th,
  Td,
  InlineBar,
  Tag,
} from "@/components/workbench";

interface WorkspaceData {
  name: string;
  description: string | null;
  dataset_count: number;
  model_count: number;
  member_count: number;
  prediction_count: number;
  data_processed_bytes: number;
}

interface Model {
  id: string;
  name: string;
  status: string;
  algorithm: string;
  task: string;
  target_column: string;
  created_at: string;
  is_deployed?: boolean;
  version?: number;
  metrics?: Record<string, unknown>;
}

interface Dataset {
  id: string;
  name: string;
  status: string;
  created_at: string;
  row_count?: number | null;
  column_count?: number | null;
}

function timeAgo(date: string | undefined | null): string {
  if (!date) return "just now";
  const parsed = new Date(date);
  if (isNaN(parsed.getTime())) return "just now";
  const seconds = Math.floor((Date.now() - parsed.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + " min ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + " h ago";
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : days + " days ago";
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Good evening";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

const ALGO_LABEL: Record<string, string> = {
  auto: "AutoML",
  flaml: "AutoML",
  random_forest: "Random forest",
  extra_trees: "Extra trees",
  gradient_boosting: "Gradient boosting",
  hist_gradient_boosting: "Histogram boosting",
  xgboost: "XGBoost",
  lightgbm: "LightGBM",
  svm: "SVM",
  knn: "k-nearest neighbours",
  neural_network: "Neural network",
  stacking: "Stacking",
  logistic_regression: "Logistic regression",
  naive_bayes: "Naive Bayes",
  linear_regression: "Linear regression",
  ridge: "Ridge",
  lasso: "Lasso",
  elastic_net: "Elastic net",
};

const BUSY = ["running", "pending", "processing", "uploading"];

type Attention = {
  id: string;
  tone: "destructive" | "warning" | "info";
  title: string;
  body: string;
  href: string;
  action: string;
};

export default function StudioOverview() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const user = useAuthStore((s) => s.user);
  const base = `/w/${slug}/studio`;

  const { data: workspace, isLoading } = useQuery({
    queryKey: ["workspace", slug],
    queryFn: () => apiClient.get<WorkspaceData>("/workspaces/" + slug),
  });

  const { data: modelsData } = useQuery({
    queryKey: ["models", slug],
    queryFn: () => apiClient.get<{ data: Model[] }>("/workspaces/" + slug + "/models?limit=500"),
    refetchInterval: (q) =>
      (q.state.data as { data?: Model[] } | undefined)?.data?.some((m) => m.status === "running" || m.status === "pending")
        ? 5000
        : false,
  });

  const { data: datasetsData } = useQuery({
    queryKey: ["datasets", slug],
    queryFn: () => apiClient.get<{ data: Dataset[] }>("/workspaces/" + slug + "/datasets?limit=500"),
  });

  const models = useMemo(() => modelsData?.data ?? [], [modelsData]);
  const datasets = useMemo(() => datasetsData?.data ?? [], [datasetsData]);
  const ws = workspace;

  const training = models.filter((m) => m.status === "running" || m.status === "pending");
  const failedModels = models.filter((m) => m.status === "failed");
  const failedDatasets = datasets.filter((d) => d.status === "failed" || d.status === "error");
  const analysing = datasets.filter((d) => BUSY.includes(d.status));
  const completed = models.filter((m) => m.status === "completed");
  const deployed = models.filter((m) => m.is_deployed);

  // Things that need a person, from real states only.
  const attention = useMemo(() => {
    const items: Attention[] = [];
    failedModels.slice(0, 2).forEach((m) =>
      items.push({
        id: "fm-" + m.id,
        tone: "destructive",
        title: `${m.name} failed to train`,
        body: "Open it to see the error, then retrain with other settings.",
        href: `${base}/models/${m.id}`,
        action: "Review",
      })
    );
    failedDatasets.slice(0, 1).forEach((d) =>
      items.push({
        id: "fd-" + d.id,
        tone: "destructive",
        title: `${d.name} could not be analysed`,
        body: "The file may be malformed. Open it to see what went wrong.",
        href: `${base}/data/${d.id}`,
        action: "Open",
      })
    );
    if (completed.length > 0 && deployed.length === 0) {
      const best = [...completed].sort(
        (a, b) => (primaryMetric(b.task, b.metrics).value ?? -Infinity) - (primaryMetric(a.task, a.metrics).value ?? -Infinity)
      )[0];
      items.push({
        id: "deploy",
        tone: "info",
        title: "No model is deployed yet",
        body: `${best.name} is your best-scoring model. Deploy it to serve predictions.`,
        href: `${base}/models/${best.id}`,
        action: "Open model",
      });
    }
    return items.slice(0, 3);
  }, [failedModels, failedDatasets, completed, deployed, base]);

  const topModels = useMemo(
    () =>
      [...models]
        .sort((a, b) => Number(!!b.is_deployed) - Number(!!a.is_deployed) || new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 6),
    [models]
  );

  const recentData = useMemo(
    () => [...datasets].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5),
    [datasets]
  );

  const activity = useMemo(() => {
    const items: { id: string; title: string; body: string; time: string; when: number; href: string; kind: "model" | "data"; status: string }[] = [];
    models.forEach((m) =>
      items.push({
        id: "m-" + m.id,
        title: m.name,
        body:
          m.status === "completed"
            ? `Trained · ${ALGO_LABEL[m.algorithm] ?? m.algorithm}`
            : m.status === "failed"
              ? "Training failed"
              : "Training",
        time: timeAgo(m.created_at),
        when: new Date(m.created_at).getTime(),
        href: `${base}/models/${m.id}`,
        kind: "model",
        status: m.status,
      })
    );
    datasets.forEach((d) =>
      items.push({
        id: "d-" + d.id,
        title: d.name,
        body: d.row_count ? `${d.row_count.toLocaleString()} rows · ${d.column_count ?? "?"} columns` : "Uploaded",
        time: timeAgo(d.created_at),
        when: new Date(d.created_at).getTime(),
        href: `${base}/data/${d.id}`,
        kind: "data",
        status: d.status,
      })
    );
    return items.sort((a, b) => b.when - a.when).slice(0, 6);
  }, [models, datasets, base]);

  const firstName = user?.displayName?.split(" ")[0];
  const isEmpty = datasets.length === 0 && models.length === 0;

  const actions = (
    <>
      <Button size="sm" variant="secondary" asChild data-tour="overview-upload">
        <Link href={`${base}/data/upload`}>
          <Upload className="h-3.5 w-3.5" />
          Upload data
        </Link>
      </Button>
      <Button size="sm" variant="primary" asChild data-tour="overview-train">
        <Link href={`${base}/models/train`}>
          <Plus className="h-3.5 w-3.5" />
          Train a model
        </Link>
      </Button>
    </>
  );

  return (
    <MainPane
      title={firstName ? `${greeting()}, ${firstName}` : greeting()}
      meta={
        <>
          <span>{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span>
          <span>{ws?.description || ws?.name || "Your workspace"}</span>
        </>
      }
      actions={actions}
    >
      {isLoading ? (
        <>
          <Skeleton className="h-[86px] rounded-[12px]" />
          <Skeleton className="h-56 rounded-[12px]" />
        </>
      ) : (
        <>
          <MetricStrip tour="overview-metrics">
            <Metric label="Datasets" value={(ws?.dataset_count ?? datasets.length).toLocaleString()} />
            <Metric
              label="Models"
              value={(ws?.model_count ?? models.length).toLocaleString()}
              detail={
                training.length > 0 ? (
                  <span className="inline-flex items-center gap-1 text-primary">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    {training.length} training
                  </span>
                ) : undefined
              }
            />
            <Metric label="Deployed" value={deployed.length.toLocaleString()} tone={deployed.length > 0 ? "success" : undefined} />
            <Metric label="Predictions" value={(ws?.prediction_count ?? 0).toLocaleString()} />
          </MetricStrip>

          {isEmpty ? (
            <EmptyStart base={base} slug={slug} />
          ) : (
            <>
              {(attention.length > 0 || analysing.length > 0 || training.length > 0) && (
                <Section title="Needs attention" tour="overview-attention">
                  <div className="space-y-2">
                    {attention.map((a) => (
                      <Notice
                        key={a.id}
                        tone={a.tone}
                        title={a.title}
                        action={
                          <Link href={a.href} className="inline-flex items-center gap-0.5 text-callout font-medium text-link hover:underline">
                            {a.action}
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        }
                      >
                        {a.body}
                      </Notice>
                    ))}
                    {training.length > 0 && (
                      <Notice
                        tone="info"
                        title={training.length === 1 ? `${training[0].name} is training` : `${training.length} models are training`}
                        action={
                          <Link
                            href={training.length === 1 ? `${base}/models/${training[0].id}` : `${base}/models`}
                            className="inline-flex items-center gap-0.5 text-callout font-medium text-link hover:underline"
                          >
                            Open
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        }
                      >
                        This page updates by itself when training finishes.
                      </Notice>
                    )}
                    {analysing.length > 0 && (
                      <Notice
                        tone="info"
                        title={analysing.length === 1 ? `${analysing[0].name} is still being analysed` : `${analysing.length} datasets are still being analysed`}
                        action={
                          <Link
                            href={analysing.length === 1 ? `${base}/data/${analysing[0].id}` : `${base}/data`}
                            className="inline-flex items-center gap-0.5 text-callout font-medium text-link hover:underline"
                          >
                            Open
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        }
                      >
                        Profiling, charts and the summary appear when it is done.
                      </Notice>
                    )}
                  </div>
                </Section>
              )}

              <Section
                title="Models"
                tour="overview-models"
                actions={
                  <Link href={`${base}/models`} className="text-callout text-link hover:underline">
                    See all
                  </Link>
                }
              >
                <Group>
                  {topModels.length === 0 ? (
                    <EmptyState
                      icon={FlaskConical}
                      title="No models yet"
                      description="Pick a column to predict; AutoML tries the algorithms and keeps the best."
                      action={
                        <Button size="sm" variant="secondary" asChild>
                          <Link href={`${base}/models/train`}>Train your first model</Link>
                        </Button>
                      }
                    />
                  ) : (
                    <Table>
                      <thead>
                        <tr>
                          <Th>Name</Th>
                          <Th className="hidden @2xl:table-cell">Algorithm</Th>
                          <Th className="hidden @xl:table-cell">Status</Th>
                          <Th align="right">Score</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {topModels.map((m) => {
                          const pm = primaryMetric(m.task, m.metrics);
                          return (
                            <tr key={m.id} className="transition-colors hover:bg-fill">
                              <Td>
                                <Link href={`${base}/models/${m.id}`} className="block min-w-0">
                                  <span className="flex items-center gap-2">
                                    <span className="truncate font-medium text-foreground">{m.name}</span>
                                    {m.is_deployed && <Tag tone="success">Live</Tag>}
                                  </span>
                                  <span className="block truncate text-subhead text-muted-foreground">predicts {m.target_column}</span>
                                </Link>
                              </Td>
                              <Td className="hidden text-muted-foreground @2xl:table-cell">{ALGO_LABEL[m.algorithm] ?? m.algorithm}</Td>
                              <Td className="hidden @xl:table-cell">
                                <StatusLabel status={m.status} />
                              </Td>
                              <Td align="right" className="w-36">
                                {m.status === "completed" && pm.value != null ? (
                                  <span className="block">
                                    <span className="flex items-baseline justify-end gap-1.5">
                                      <span className="text-subhead text-muted-foreground">{pm.label}</span>
                                      <span className="font-semibold text-foreground">{pm.value.toFixed(2)}</span>
                                    </span>
                                    <InlineBar value={Math.max(0, pm.value)} className="mt-1" />
                                  </span>
                                ) : (
                                  <StatusLabel status={m.status} className="@xl:hidden" />
                                )}
                              </Td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </Table>
                  )}
                </Group>
              </Section>

              <div className="grid gap-8 @4xl:grid-cols-2">
                <Section
                  title="Recent data"
                  tour="overview-data"
                  actions={
                    <Link href={`${base}/data`} className="text-callout text-link hover:underline">
                      See all
                    </Link>
                  }
                >
                  <Group rows>
                    {recentData.length === 0 ? (
                      <p className="px-4 py-8 text-center text-callout text-muted-foreground">No data yet.</p>
                    ) : (
                      recentData.map((d) => (
                        <Link key={d.id} href={`${base}/data/${d.id}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-fill">
                          <Database className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-callout text-foreground">{d.name}</span>
                            <span className="block truncate text-subhead tabular-nums text-muted-foreground">
                              {d.row_count ? `${d.row_count.toLocaleString()} rows · ${d.column_count ?? "?"} columns` : timeAgo(d.created_at)}
                            </span>
                          </span>
                          <StatusLabel status={d.status} className="shrink-0" />
                        </Link>
                      ))
                    )}
                  </Group>
                </Section>

                <Section title="Recent activity" tour="overview-activity">
                  <Group rows>
                    {activity.length === 0 ? (
                      <p className="px-4 py-8 text-center text-callout text-muted-foreground">Nothing yet.</p>
                    ) : (
                      activity.map((a) => (
                        <Link key={a.id} href={a.href} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-fill">
                          <span className="shrink-0 text-muted-foreground" aria-hidden="true">
                            {a.status === "running" || a.status === "pending" ? (
                              <Loader2 className="h-4 w-4 animate-spin text-primary" />
                            ) : a.kind === "model" ? (
                              <FlaskConical className="h-4 w-4" />
                            ) : (
                              <Database className="h-4 w-4" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-callout text-foreground">{a.title}</span>
                            <span className={a.status === "failed" ? "block truncate text-subhead text-destructive" : "block truncate text-subhead text-muted-foreground"}>
                              {a.body}
                            </span>
                          </span>
                          <span className="shrink-0 text-subhead tabular-nums text-muted-foreground">{a.time}</span>
                        </Link>
                      ))
                    )}
                  </Group>
                </Section>
              </div>
            </>
          )}
        </>
      )}
    </MainPane>
  );
}

/** First run: three clear steps instead of empty charts. */
function EmptyStart({ base, slug }: { base: string; slug: string }) {
  const steps = [
    { n: 1, title: "Bring your data", body: "CSV, Excel, Parquet, JSON or a zip of images. We profile every column.", href: `${base}/data/upload`, icon: Upload, cta: "Upload data" },
    { n: 2, title: "Train a model", body: "Pick what to predict. AutoML tries the algorithms and keeps the best.", href: `${base}/models/train`, icon: FlaskConical, cta: "Train" },
    { n: 3, title: "Invite your team", body: "Five roles, from viewer to owner, decide who can train and deploy.", href: `/w/${slug}/members/invite`, icon: Users, cta: "Invite" },
  ];
  return (
    <Section title="Get started" description="Three steps from a file to a model that serves predictions." tour="overview-start">
      <Group rows>
        {steps.map((s) => (
          <Link key={s.n} href={s.href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-fill">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-fill-strong text-subhead font-semibold tabular-nums text-foreground">
              {s.n}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-callout font-medium text-foreground">{s.title}</span>
              <span className="block text-subhead text-muted-foreground">{s.body}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 text-callout text-link">
              {s.cta}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </Link>
        ))}
      </Group>
    </Section>
  );
}
