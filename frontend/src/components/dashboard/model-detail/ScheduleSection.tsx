"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock, Plus, Trash2, Play, Pause, Loader2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/motion";
import { Section, Group, EmptyState, Field, NativeSelect, Notice, TextInput } from "@/components/workbench";
import { usePlatform } from "@/lib/platform";
import type { PipelineSchedule } from "@/types";

type Kind = PipelineSchedule["schedule_type"];

const KINDS: { value: Kind; label: string; help: string }[] = [
  { value: "training", label: "Retrain", help: "Trains a new version with the same settings on the chosen dataset." },
  { value: "prediction", label: "Batch predict", help: "Scores the chosen file with the deployed version." },
  { value: "drift", label: "Drift check", help: "Compares recent predictions with the training data and alerts you." },
];

const CRON_EXAMPLES = [
  { label: "Every hour", value: "0 * * * *" },
  { label: "Daily 06:00", value: "0 6 * * *" },
  { label: "Mondays 06:00", value: "0 6 * * 1" },
  { label: "1st of month", value: "0 6 1 * *" },
];

function when(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** The Schedule tab: retrain, batch-predict and drift-check runs for this model. */
export function ScheduleSection({ slug, modelId }: { slug: string; modelId: string }) {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [cron, setCron] = useState("0 6 * * 1");
  const [kind, setKind] = useState<Kind>("drift");
  const [datasetId, setDatasetId] = useState("");
  const [labelledId, setLabelledId] = useState("");
  const [days, setDays] = useState(7);
  const [autoDeploy, setAutoDeploy] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data } = useQuery({
    queryKey: ["schedules", slug],
    queryFn: () => apiClient.get<{ data: PipelineSchedule[] }>(`/workspaces/${slug}/schedules?limit=100`),
  });
  const { data: datasets } = useQuery({
    queryKey: ["datasets", slug, "for-schedules"],
    queryFn: () => apiClient.get<{ data: { id: string; name: string }[] }>(`/workspaces/${slug}/datasets?limit=100`),
    enabled: showForm,
  });
  const schedules = (data?.data ?? []).filter((s) => s.model_id === modelId);

  const toggle = useMutation({
    mutationFn: (s: PipelineSchedule) =>
      apiClient.patch(`/workspaces/${slug}/schedules/${s.id}`, {
        body: {
          model_id: s.model_id, name: s.name, schedule_type: s.schedule_type,
          cron_expression: s.cron_expression, config: s.config, is_active: !s.is_active,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["schedules", slug] });
      toast.success("Schedule updated");
    },
    onError: (e: any) => toast.error(e.message || "Could not update the schedule"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/workspaces/${slug}/schedules/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["schedules", slug] });
      toast.success("Schedule deleted");
    },
  });

  const create = async () => {
    if (!name.trim()) { toast.error("Name the schedule"); return; }
    if (kind === "prediction" && !datasetId) { toast.error("Choose the file to score"); return; }
    const config: Record<string, unknown> = {};
    if (datasetId) config.dataset_id = datasetId;
    if (kind === "training" && autoDeploy) config.auto_deploy = true;
    if (kind === "drift") {
      config.days = days;
      if (labelledId) config.labelled_dataset_id = labelledId;
    }
    setSaving(true);
    try {
      await apiClient.post(`/workspaces/${slug}/schedules`, {
        body: { model_id: modelId, name: name.trim(), schedule_type: kind, cron_expression: cron, config, is_active: true },
      });
      qc.invalidateQueries({ queryKey: ["schedules", slug] });
      setShowForm(false);
      setName("");
      toast.success("Schedule created");
    } catch (err: any) {
      toast.error(err.message || "Could not create the schedule");
    } finally {
      setSaving(false);
    }
  };

  const datasetOptions = datasets?.data ?? [];
  const schedulesOn = usePlatform().features.schedules;

  return (
    <>
      {!schedulesOn && (
        <Notice title="Schedules are off on this test deployment">
          Nothing runs here while nobody uses the site, so timetabled runs aren&apos;t available. Retrain, score a
          file or check drift from this model&apos;s other tabs instead.
        </Notice>
      )}
      <Section
        tour="schedule-list"
        title="Schedules"
        description="Checked every minute; times are in UTC."
        actions={!showForm && (
          <Button variant="secondary" size="sm" data-tour="schedule-add" disabled={!schedulesOn} onClick={() => setShowForm(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add schedule
          </Button>
        )}
      >
        {schedules.length === 0 ? (
          !showForm && (
            <Group>
              <EmptyState icon={Clock} title="No schedules for this model" description="Retrain, score a file or check drift on a timetable." />
            </Group>
          )
        ) : (
          <Group rows>
            {schedules.map((s) => (
              <div key={s.id} className="flex items-start gap-3 px-4 py-3">
                <span className={cn("mt-0.5 shrink-0", s.is_active ? "text-success" : "text-muted-foreground")}>
                  {s.is_active ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="truncate text-callout font-medium">
                    {s.name}
                    <span className="ml-2 text-subhead font-normal text-muted-foreground">{s.is_active ? "Active" : "Paused"}</span>
                  </p>
                  <p className="text-subhead text-muted-foreground">
                    <span className="font-mono">{s.cron_expression}</span> · {KINDS.find((k) => k.value === s.schedule_type)?.label ?? s.schedule_type}
                  </p>
                  <p className="text-subhead text-muted-foreground">
                    Last run {when(s.last_run_at)} · next {s.is_active ? when(s.next_run_at) : "paused"}
                  </p>
                  {s.error_message && (
                    <p className="flex items-start gap-1 text-subhead text-destructive">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span>Last run failed: {s.error_message}</span>
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => toggle.mutate(s)}
                    aria-label={s.is_active ? "Pause schedule" : "Resume schedule"}
                    data-tour="schedule-pause"
                    className="text-muted-foreground"
                  >
                    {s.is_active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => remove.mutate(s.id)}
                    aria-label="Delete schedule"
                    data-tour="schedule-delete"
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </Group>
        )}
      </Section>

      {showForm && (
        <Section tour="schedule-form" title="New schedule" description={KINDS.find((k) => k.value === kind)?.help}>
          <div className="grid max-w-2xl gap-4 @xl:grid-cols-2">
            <Field label="Name" htmlFor="schedule-name" className="@xl:col-span-2" tour="schedule-name">
              <TextInput id="schedule-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Schedule name" />
            </Field>
            <Field label="What it does" className="@xl:col-span-2" tour="schedule-kind">
              <SegmentedControl<Kind>
                ariaLabel="Schedule type"
                value={kind}
                onChange={setKind}
                options={KINDS.map((k) => ({ value: k.value, label: k.label }))}
                className="w-full"
              />
            </Field>
            <Field
              label={kind === "training" ? "Training data (default: the model's own dataset)"
                : kind === "prediction" ? "File to score"
                : "Compare a dataset instead of logged predictions (optional)"}
              className="@xl:col-span-2"
              tour="schedule-dataset"
            >
              <NativeSelect value={datasetId} onChange={(e) => setDatasetId(e.target.value)}>
                <option value="">{kind === "prediction" ? "Choose a dataset" : "—"}</option>
                {datasetOptions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </NativeSelect>
            </Field>

            {kind === "training" && (
              <label className="flex items-center gap-2 text-callout @xl:col-span-2" data-tour="schedule-autodeploy">
                <input type="checkbox" checked={autoDeploy} onChange={(e) => setAutoDeploy(e.target.checked)} className="accent-[hsl(var(--primary))]" />
                Deploy the new version if it scores at least as well as the deployed one
              </label>
            )}
            {kind === "drift" && (
              <>
                <Field label="Look back (days)" htmlFor="schedule-days" tour="schedule-days">
                  <TextInput id="schedule-days" type="number" min={1} max={365} value={days}
                    onChange={(e) => setDays(Math.max(1, Math.min(365, Number(e.target.value) || 7)))} />
                </Field>
                <Field label="Labelled rows for a performance check" tour="schedule-labelled">
                  <NativeSelect value={labelledId} onChange={(e) => setLabelledId(e.target.value)}>
                    <option value="">None</option>
                    {datasetOptions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </NativeSelect>
                </Field>
              </>
            )}

            <Field label="When (cron)" htmlFor="schedule-cron" className="@xl:col-span-2" tour="schedule-cron">
              <TextInput id="schedule-cron" value={cron} onChange={(e) => setCron(e.target.value)} placeholder="0 6 * * 1" className="font-mono" />
              <div className="flex flex-wrap gap-1 pt-0.5">
                {CRON_EXAMPLES.map((ex) => (
                  <button
                    key={ex.value}
                    type="button"
                    onClick={() => setCron(ex.value)}
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-subhead transition-colors",
                      cron === ex.value ? "bg-fill-strong text-foreground" : "text-muted-foreground hover:bg-fill hover:text-foreground"
                    )}
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </Field>
            <div className="flex gap-2 @xl:col-span-2">
              <Button variant="primary" size="sm" data-tour="schedule-create" onClick={create} disabled={saving}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Create
              </Button>
              <Button variant="ghost" size="sm" data-tour="schedule-cancel" onClick={() => setShowForm(false)}>Cancel</Button>
            </div>
          </div>
        </Section>
      )}
    </>
  );
}
