"use client";

import { useState, useEffect, useCallback } from "react";
import { Check, CheckCircle2, Copy, Globe, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MainPane, Section, Group, Field, TextInput, TextArea, Metric, MetricStrip } from "@/components/workbench";

interface WorkspaceDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  workspace_type: "public" | "private";
  owner_id: string;
  is_archived: boolean;
  member_count: number;
  dataset_count: number;
  model_count: number;
}

export type Back = { href: string; label: string };

const VISIBILITY = [
  { value: "private" as const, label: "Private", hint: "Invite only", icon: Lock },
  { value: "public" as const, label: "Public", hint: "Anyone with the link", icon: Globe },
];

export function GeneralSection({ slug, back }: { slug: string; back: Back }) {
  const [workspace, setWorkspace] = useState<WorkspaceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("private");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const fetchWorkspace = useCallback(async () => {
    try {
      const data = await apiClient.get<WorkspaceDetail>(`/workspaces/${slug}`);
      setWorkspace(data);
      setName(data.name);
      setDescription(data.description || "");
      setVisibility(data.workspace_type);
    } catch {}
    setLoading(false);
  }, [slug]);

  useEffect(() => {
    fetchWorkspace();
  }, [fetchWorkspace]);

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error("Workspace name is required");
      return;
    }
    setSaving(true);
    setSaved(false);
    try {
      const updated = await apiClient.patch<WorkspaceDetail>(`/workspaces/${slug}`, {
        body: {
          name: name.trim(),
          description: description.trim() || null,
          workspace_type: visibility,
        },
      });
      setWorkspace(updated);
      setSaved(true);
      toast.success("Settings saved");
      setTimeout(() => setSaved(false), 2000);
    } catch {
      toast.error("Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const copySlug = () => {
    navigator.clipboard.writeText(workspace?.id || slug);
    setCopied(true);
    toast.success("Workspace ID copied");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <MainPane
      title="General"
      meta="Name, description and who can find this workspace"
      back={back}
      actions={
        <Button size="sm" variant="primary" onClick={handleSave} disabled={saving || loading}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : saved ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
          {saved ? "Saved" : "Save changes"}
        </Button>
      }
    >
      {loading ? (
        <>
          <Skeleton className="h-[86px] rounded-[12px]" />
          <Skeleton className="h-48 rounded-[12px]" />
        </>
      ) : (
        <>
          <MetricStrip className="@2xl:grid-cols-3" tour="settings-general-metrics">
            <Metric label="Members" value={(workspace?.member_count ?? 0).toLocaleString()} />
            <Metric label="Datasets" value={(workspace?.dataset_count ?? 0).toLocaleString()} />
            <Metric label="Models" value={(workspace?.model_count ?? 0).toLocaleString()} />
          </MetricStrip>

          <Section title="Details" tour="settings-general-details">
            <div className="grid max-w-xl gap-5">
              <Field
                label="Name"
                htmlFor="ws-name"
                hint={
                  <span className="flex justify-between gap-4">
                    <span>Visible to workspace members</span>
                    <span className="tabular-nums">{name.length}/256</span>
                  </span>
                }
              >
                <TextInput id="ws-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="My Workspace" maxLength={256} />
              </Field>
              <Field
                label="Description"
                htmlFor="ws-desc"
                hint={
                  <span className="flex justify-between gap-4">
                    <span>A short line for your team</span>
                    <span className="tabular-nums">{description.length}/2000</span>
                  </span>
                }
              >
                <TextArea
                  id="ws-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What is this workspace for?"
                  rows={3}
                  maxLength={2000}
                  className="resize-none"
                />
              </Field>
            </div>
          </Section>

          <Section title="Visibility" tour="settings-visibility">
            <Group rows className="max-w-xl">
              {VISIBILITY.map((v) => {
                const active = visibility === v.value;
                return (
                  <button
                    key={v.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setVisibility(v.value)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-fill"
                  >
                    <v.icon className={cn("h-4 w-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-callout text-foreground">{v.label}</span>
                      <span className="block text-subhead text-muted-foreground">{v.hint}</span>
                    </span>
                    {active && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
                  </button>
                );
              })}
            </Group>
          </Section>

          <Section tour="settings-workspace-id" title="Workspace ID" description="The unique identifier for API integrations.">
            <Group className="flex max-w-xl items-center gap-3 px-4 py-2.5">
              <code className="min-w-0 flex-1 truncate font-mono text-subhead text-foreground">{workspace?.id || slug}</code>
              <Button size="sm" variant="ghost" onClick={copySlug} aria-label="Copy workspace ID">
                {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </Group>
          </Section>
        </>
      )}
    </MainPane>
  );
}
