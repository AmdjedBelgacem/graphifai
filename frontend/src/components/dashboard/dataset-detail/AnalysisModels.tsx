"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { downloadFromApi } from "./download";
import { Button } from "@/components/ui/button";
import { Section, Group, NativeSelect, TextInput } from "@/components/workbench";

type Kind = "segments" | "anomalies";
interface Saved { id: string; name: string; kind: Kind; summary: string; columns: string[]; created_at: string }


/** Save the current segmentation / detector so it can score new files. */
export function SaveAnalysis({ slug, datasetId, kind, params }: {
  slug: string; datasetId: string; kind: Kind; params: Record<string, unknown>;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const save = useMutation({
    mutationFn: () => apiClient.post(`/workspaces/${slug}/analysis-models`, {
      body: { dataset_id: datasetId, kind, name: name.trim(), ...params },
    }),
    onSuccess: () => {
      toast.success("Saved: it can now score new files");
      qc.invalidateQueries({ queryKey: ["analysis-models", slug] });
      setOpen(false);
      setName("");
    },
    onError: (e: any) => toast.error(e.message || "Could not save"),
  });
  if (!open) {
    return <Button variant="secondary" size="sm" onClick={() => setOpen(true)}><Save className="h-3.5 w-3.5" />Save as model</Button>;
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Model name" className="h-7 w-40" autoFocus />
      <Button variant="primary" size="sm" disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>
        {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Save
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
    </span>
  );
}

/** Saved segmentations / detectors: score any dataset of the workspace with one. */
export function SavedAnalyses({ slug, kind }: { slug: string; kind: Kind }) {
  const qc = useQueryClient();
  const [target, setTarget] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: ["analysis-models", slug],
    queryFn: () => apiClient.get<{ data: Saved[] }>(`/workspaces/${slug}/analysis-models`),
  });
  const { data: datasets } = useQuery({
    queryKey: ["datasets", slug, "for-analysis-models"],
    queryFn: () => apiClient.get<{ data: { id: string; name: string }[] }>(`/workspaces/${slug}/datasets?limit=100`),
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/workspaces/${slug}/analysis-models/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["analysis-models", slug] }),
  });
  const saved = (data?.data ?? []).filter((m) => m.kind === kind);
  if (saved.length === 0) return null;

  const score = async (m: Saved) => {
    const ds = (datasets?.data ?? []).find((d) => d.id === target[m.id]);
    if (!ds) { toast.error("Choose a dataset to score"); return; }
    setBusy(m.id);
    try {
      await downloadFromApi(`/workspaces/${slug}/analysis-models/${m.id}/score-file`, `${ds.name}_${m.kind}.csv`,
        { dataset_id: ds.id });
    } catch (e) {
      toast.error("Scoring failed", { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section
      title={`Saved ${kind === "segments" ? "segmentations" : "unusual-row detectors"}`}
      description={`Score another file with the same columns: it comes back with ${kind === "segments" ? "a segment column (0 = noise for density)" : "anomaly_score and is_anomaly columns"}.`}
    >
      <Group rows>
        {saved.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block text-callout font-medium">{m.name}</span>
              <span className="block text-subhead text-muted-foreground">{m.summary}</span>
            </span>
            <NativeSelect value={target[m.id] ?? ""} onChange={(e) => setTarget({ ...target, [m.id]: e.target.value })}
              aria-label={`Dataset to score with ${m.name}`} className="h-7 w-48">
              <option value="">Dataset to score…</option>
              {(datasets?.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </NativeSelect>
            <Button variant="secondary" size="sm" onClick={() => score(m)} disabled={busy === m.id}>
              {busy === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}Score
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={`Delete ${m.name}`} onClick={() => remove.mutate(m.id)}
              className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></Button>
          </div>
        ))}
      </Group>
    </Section>
  );
}
