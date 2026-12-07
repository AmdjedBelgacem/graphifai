"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Clock, Plus, Trash2, Play, Pause, Loader2, CheckCircle2, XCircle } from "lucide-react";
import { toast } from "sonner";
import type { PipelineSchedule } from "@/types";

interface ScheduleSectionProps {
  slug: string;
  modelId: string;
}

export function ScheduleSection({ slug, modelId }: ScheduleSectionProps) {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [cron, setCron] = useState("0 */6 * * *");
  const [scheduleType, setScheduleType] = useState<"training" | "prediction">("training");
  const [saving, setSaving] = useState(false);

  const { data } = useQuery({
    queryKey: ["schedules", slug, modelId],
    queryFn: () =>
      apiClient.get<{ data: PipelineSchedule[] }>(`/workspaces/${slug}/schedules`),
  });

  const schedules = (data?.data ?? []).filter((s) => s.modelId === modelId);

  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiClient.patch(`/workspaces/${slug}/schedules/${id}`, {
        body: { is_active: !isActive } as any,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["schedules", slug] });
      toast.success("Schedule updated");
    },
  });

  const deleteSchedule = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/workspaces/${slug}/schedules/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["schedules", slug] });
      toast.success("Schedule deleted");
    },
  });

  const handleCreate = async () => {
    if (!name.trim()) { toast.error("Enter a schedule name"); return; }
    setSaving(true);
    try {
      await apiClient.post(`/workspaces/${slug}/schedules`, {
        body: {
          model_id: modelId,
          name: name.trim(),
          schedule_type: scheduleType,
          cron_expression: cron,
          config: {},
          is_active: true,
        },
      });
      qc.invalidateQueries({ queryKey: ["schedules", slug] });
      setShowForm(false);
      setName("");
      toast.success("Schedule created");
    } catch (err: any) {
      toast.error(err.message || "Failed to create schedule");
    } finally {
      setSaving(false);
    }
  };

  const cronExamples = [
    { label: "Every 6 hours", value: "0 */6 * * *" },
    { label: "Daily at midnight", value: "0 0 * * *" },
    { label: "Weekly on Monday", value: "0 0 * * 1" },
    { label: "Every hour", value: "0 * * * *" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-medium">Schedules</span>
        </div>
        <Button variant="outline" size="sm" onClick={() => setShowForm(!showForm)} className="h-7 text-[11px] px-2.5">
          <Plus className="h-3 w-3 mr-1" />
          Add Schedule
        </Button>
      </div>

      {/* Create Form */}
      {showForm && (
        <Card>
          <CardContent className="p-3 space-y-3">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Schedule name"
              className="h-8 text-xs"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setScheduleType("training")}
                className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                  scheduleType === "training" ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
                }`}
              >
                Training
              </button>
              <button
                onClick={() => setScheduleType("prediction")}
                className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                  scheduleType === "prediction" ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
                }`}
              >
                Prediction
              </button>
            </div>
            <div>
              <input
                value={cron}
                onChange={(e) => setCron(e.target.value)}
                placeholder="0 */6 * * *"
                className="w-full h-8 rounded-lg border border-border bg-background px-3 text-xs font-mono text-foreground outline-none focus:ring-2 focus:ring-ring"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {cronExamples.map((ex) => (
                  <button
                    key={ex.value}
                    onClick={() => setCron(ex.value)}
                    className={`rounded px-1.5 py-0.5 text-[9px] transition-colors ${
                      cron === ex.value ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowForm(false)} className="flex-1 h-7 text-[11px]">
                Cancel
              </Button>
              <Button size="sm" onClick={handleCreate} disabled={saving} className="flex-1 h-7 text-[11px]">
                {saving ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Plus className="h-3 w-3 mr-1" />}
                Create
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Schedule List */}
      {schedules.length === 0 && !showForm && (
        <p className="text-xs text-muted-foreground text-center py-4">No schedules configured</p>
      )}
      {schedules.map((s) => (
        <div key={s.id} className="flex items-center gap-3 rounded-lg border border-border p-3">
          <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${s.isActive ? "bg-emerald-500/10" : "bg-muted"}`}>
            {s.isActive ? <Play className="h-3.5 w-3.5 text-emerald-500" /> : <Pause className="h-3.5 w-3.5 text-muted-foreground" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium truncate">{s.name}</p>
            <p className="text-[10px] text-muted-foreground font-mono">{s.cronExpression} · {s.scheduleType}</p>
            {s.lastRunAt && (
              <p className="text-[10px] text-muted-foreground/60">
                Last run: {new Date(s.lastRunAt).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => toggleActive.mutate({ id: s.id, isActive: s.isActive })}
              className="rounded p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            >
              {s.isActive ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </button>
            <button
              onClick={() => deleteSchedule.mutate(s.id)}
              className="rounded p-1.5 text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
