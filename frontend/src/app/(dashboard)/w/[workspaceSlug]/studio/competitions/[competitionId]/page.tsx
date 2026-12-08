"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3, Download, FileCode2, Layers, LayoutDashboard, ListChecks, Loader2, Pencil, Presentation, ShieldCheck, Trash2,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AnimatedBar } from "@/components/motion";
import { StatusLabel } from "@/components/dashboard/StatusLabel";
import { EmptyState, Group, InspectorSection, MainPane, Notice, Properties, Section } from "@/components/workbench";
import { SetupForm, type RunSettings } from "@/components/dashboard/competition/SetupForm";
import { ModelsTab, OverviewTab, SubmissionTab, ValidationTab } from "@/components/dashboard/competition/Results";
import { KaggleSubmissions, KaggleSubmitButton, kaggleFacts } from "@/components/dashboard/competition/Kaggle";
import {
  type Competition, type CompetitionSpec, type MetricInfo, OUTPUT_LABEL, competitionStatus, downloadFile, fmtScore, fmtSeconds,
} from "@/components/dashboard/competition/shared";

export default function CompetitionPage() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const id = params.competitionId as string;
  const router = useRouter();
  const queryClient = useQueryClient();
  const { canTrain, canExport, hasPermission } = usePermissions();
  const base = `/w/${slug}/studio/competitions`;
  const api = `/workspaces/${slug}/competitions/${id}`;
  const [editing, setEditing] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const { data: c, isLoading, isError } = useQuery({
    queryKey: ["competition", slug, id],
    queryFn: () => apiClient.get<Competition>(api),
    refetchInterval: (q) => {
      const s = (q.state.data as Competition | undefined)?.status;
      return s === "running" || s === "queued" || s === "importing" ? 2000 : false;
    },
  });
  const { data: metricsData } = useQuery({
    queryKey: ["competition-metrics"],
    queryFn: () => apiClient.get<{ data: MetricInfo[] }>(`/workspaces/${slug}/competitions/metrics`),
    staleTime: Infinity,
  });
  const metrics = metricsData?.data ?? [];

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["competition", slug, id] });
    queryClient.invalidateQueries({ queryKey: ["competitions", slug] });
  };

  const run = useMutation({
    mutationFn: async ({ spec, settings }: { spec: Partial<CompetitionSpec>; settings: RunSettings }) => {
      await apiClient.patch(api, { body: { spec } });
      return apiClient.post<Competition>(`${api}/run`, { body: settings });
    },
    onMutate: () => setRunError(null),
    onSuccess: () => {
      setEditing(false);
      refresh();
    },
    onError: (err: unknown) => setRunError(err instanceof Error ? err.message : "Couldn't start the run"),
  });

  const reread = useMutation({
    mutationFn: () => apiClient.patch<Competition>(api, { body: { reread: true } }),
    onSuccess: () => {
      toast.success("Read the brief and files again");
      refresh();
    },
    onError: (err: unknown) => toast.error(err instanceof Error ? err.message : "Couldn't read the brief"),
  });

  const remove = useMutation({
    mutationFn: () => apiClient.delete(api),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["competitions", slug] });
      router.push(base);
    },
    onError: (err: unknown) => toast.error(err instanceof Error ? err.message : "Couldn't delete"),
  });

  async function download(kind: "submission" | "notebook" | "presentation" | "powerbi") {
    if (!c) return;
    setBusy(kind);
    try {
      const name = {
        submission: "submission.csv",
        notebook: `${c.name}.ipynb`,
        presentation: `${c.name}.pptx`,
        powerbi: `${c.name} (Power BI).zip`,
      }[kind];
      await downloadFile(`${api}/${kind}`, name);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Download failed");
    } finally {
      setBusy(null);
    }
  }

  if (isLoading) {
    return (
      <MainPane title={<Skeleton className="h-7 w-56" />} back={{ href: base, label: "Competitions" }}>
        <div className="space-y-4">
          <Skeleton className="h-24 rounded-[12px]" />
          <Skeleton className="h-64 rounded-[12px]" />
        </div>
      </MainPane>
    );
  }
  if (isError || !c) {
    return (
      <MainPane title="Competition" back={{ href: base, label: "Competitions" }}>
        <EmptyState icon={Trophy} title="Competition not found" description="It may have been deleted." />
      </MainPane>
    );
  }

  const report = c.report ?? null;
  const spec = c.spec;
  const active = c.status === "queued" || c.status === "running" || c.status === "importing";
  const importing = c.status === "importing";
  const importFailed = c.status === "failed" && !!c.kaggle && !c.train_dataset_id;
  const hasSpec = !!spec && Object.keys(spec).length > 0;
  const showForm = hasSpec && (c.status === "draft" || editing || (c.status === "failed" && !report));
  const status = competitionStatus(c);
  const duration =
    c.started_at && c.finished_at ? (new Date(c.finished_at).getTime() - new Date(c.started_at).getTime()) / 1000 : null;

  const inspector = (
    <>
      <InspectorSection title="Setup" tour="competition-setup-facts">
        <Properties
          items={[
            { label: "Metric", value: c.metric_label ?? "—" },
            { label: "Better", value: c.higher_is_better === null ? "—" : c.higher_is_better ? "Higher" : "Lower" },
            { label: "Predicts", value: spec?.target ?? "—" },
            { label: "Row id", value: spec?.id_column ?? "—" },
            { label: "Format", value: spec?.output ? OUTPUT_LABEL[spec.output] : "—" },
            { label: "Training rows", value: spec?.files?.train?.rows?.toLocaleString() ?? "—" },
            { label: "Test rows", value: spec?.files?.test?.rows?.toLocaleString() ?? "—" },
          ]}
        />
      </InspectorSection>
      {c.kaggle && (
        <InspectorSection title="Kaggle" tour="competition-kaggle-facts">
          <Properties items={kaggleFacts(c.kaggle)} />
        </InspectorSection>
      )}
      {report && (
        <InspectorSection title="Run" tour="competition-run-facts">
          <Properties
            items={[
              { label: "Estimate", value: `${fmtScore(report.estimate.mean)}${report.estimate.std != null ? ` ± ${fmtScore(report.estimate.std)}` : ""}` },
              { label: "Folds", value: `${report.validation.folds} (${report.validation.scheme})` },
              { label: "Search time", value: fmtSeconds(c.settings?.time_budget) },
              { label: "Ran for", value: fmtSeconds(duration) },
              { label: "Finished", value: c.finished_at ? formatDate(c.finished_at) : "—" },
            ]}
          />
        </InspectorSection>
      )}
    </>
  );

  const actions = (
    <>
      {c.status === "completed" && hasPermission("export_predictions") && (
        <Button size="sm" variant="primary" onClick={() => download("submission")} disabled={busy !== null} data-tour="competition-download-submission">
          {busy === "submission" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          submission.csv
        </Button>
      )}
      {c.status === "completed" && (
        <Button size="sm" variant="secondary" onClick={() => download("notebook")} disabled={busy !== null} data-tour="competition-notebook">
          {busy === "notebook" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileCode2 className="h-3.5 w-3.5" />}
          Notebook
        </Button>
      )}
      {c.status === "completed" && canExport && (
        <Button size="sm" variant="secondary" onClick={() => download("presentation")} disabled={busy !== null} data-tour="competition-deck">
          {busy === "presentation" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Presentation className="h-3.5 w-3.5" />}
          Deck
        </Button>
      )}
      {c.status === "completed" && canExport && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => download("powerbi")}
          data-tour="competition-powerbi"
          disabled={busy !== null}
          title="A Power BI project with the data inside: unzip, open the .pbip, press Refresh"
        >
          {busy === "powerbi" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LayoutDashboard className="h-3.5 w-3.5" />}
          Power BI
        </Button>
      )}
      {c.status === "completed" && c.kaggle && canTrain && <KaggleSubmitButton api={api} c={c} slug={slug} />}
      {report && !active && canTrain && !editing && (
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)} data-tour="competition-edit">
          <Pencil className="h-3.5 w-3.5" />
          Edit and run again
        </Button>
      )}
      {!active && hasPermission("delete_models") && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Delete competition"
          data-tour="competition-delete"
          title="Delete competition"
          onClick={() => {
            if (confirm(`Delete "${c.name}" and its submission? Its files stay in Data.`)) remove.mutate();
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      )}
    </>
  );

  const meta = (
    <>
      <StatusLabel status={status.status} label={status.label} />
      {c.metric_label && <span>{c.metric_label}</span>}
      {report && (
        <span className="tabular-nums">
          {fmtScore(report.estimate.mean)}
          {report.estimate.std != null && ` ± ${fmtScore(report.estimate.std)}`}
        </span>
      )}
    </>
  );

  const body = (
    <>
      {active && (
        <Section
          tour="competition-progress"
          title={importing ? "Importing from Kaggle" : c.status === "queued" ? "Waiting for a worker" : "Building the submission"}
        >
          <Group padded>
            <div className="flex items-baseline justify-between gap-4">
              <p className="text-callout text-foreground">{c.message || "Starting"}</p>
              <span className="text-subhead tabular-nums text-muted-foreground">{c.progress}%</span>
            </div>
            <AnimatedBar value={c.progress / 100} className="mt-3" label="Progress" />
            <p className="mt-3 text-subhead text-muted-foreground">
              {importing
                ? "The brief and the files come from Kaggle with your account; then you check the setup before anything runs."
                : `Search time ${fmtSeconds(c.settings?.time_budget)}, then a refit on every training row. You can leave this page; a notification arrives when it's done.`}
            </p>
          </Group>
        </Section>
      )}
      {c.status === "failed" && (
        <Notice tone="destructive" title={importFailed ? "The import failed" : "The run failed"}>
          {c.error_message || "Something went wrong."}{" "}
          {importFailed
            ? "Delete this competition and import it again once that is fixed."
            : report
              ? "The results below are from the previous run; use Edit and run again to retry."
              : "Check the setup below and run again."}
        </Notice>
      )}
      {runError && (
        <Notice tone="destructive" title="Can't run with this setup">
          {runError}
        </Notice>
      )}
      {showForm && spec ? (
        <SetupForm
          initial={spec}
          settings={c.settings}
          metrics={metrics}
          canRun={canTrain}
          running={run.isPending}
          onRun={(s, settings) => run.mutate({ spec: s, settings })}
          onReread={() => reread.mutate()}
          rereading={reread.isPending}
        />
      ) : null}
    </>
  );

  if (!report || showForm) {
    return (
      <MainPane title={c.name} meta={meta} back={{ href: base, label: "Competitions" }} actions={actions} inspector={inspector}>
        <div className="space-y-8">
          {body}
          {editing && (
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          )}
        </div>
      </MainPane>
    );
  }

  return (
    <Tabs defaultValue="overview" className="flex h-full min-h-0 min-w-0 flex-1">
      <MainPane
        title={c.name}
        meta={meta}
        back={{ href: base, label: "Competitions" }}
        actions={actions}
        inspector={inspector}
        tabs={
          <TabsList>
            <TabsTrigger value="overview"><BarChart3 className="h-3.5 w-3.5" />Overview</TabsTrigger>
            <TabsTrigger value="models"><Layers className="h-3.5 w-3.5" />Models</TabsTrigger>
            <TabsTrigger value="validation"><ShieldCheck className="h-3.5 w-3.5" />Validation</TabsTrigger>
            <TabsTrigger value="submission"><ListChecks className="h-3.5 w-3.5" />Submission</TabsTrigger>
          </TabsList>
        }
      >
        {active || c.status === "failed" ? <div className="mb-8 space-y-4">{body}</div> : null}
        <TabsContent value="overview"><OverviewTab report={report} /></TabsContent>
        <TabsContent value="models"><ModelsTab report={report} /></TabsContent>
        <TabsContent value="validation"><ValidationTab report={report} /></TabsContent>
        <TabsContent value="submission">
          <div className="space-y-8">
            <SubmissionTab report={report} />
            {c.kaggle && <KaggleSubmissions api={api} c={c} slug={slug} />}
          </div>
        </TabsContent>
      </MainPane>
    </Tabs>
  );
}
