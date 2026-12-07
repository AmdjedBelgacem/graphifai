"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { apiClient } from "@/lib/api-client";
import {
  Check,
  Loader2,
  Copy,
  CheckCircle2,
  Globe,
  Lock,
  Users,
  Database,
  BrainCircuit,
  Save,
} from "lucide-react";
import { toast } from "sonner";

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

interface Props {
  slug: string;
}

export function SettingsGeneralTab({ slug }: Props) {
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

  if (loading) {
    return (
      <Card>
        <CardContent className="p-10 flex items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  const stats = [
    { label: "Members", value: workspace?.member_count ?? 0, icon: Users, color: "text-blue-500 dark:text-blue-400" },
    { label: "Datasets", value: workspace?.dataset_count ?? 0, icon: Database, color: "text-amber-500 dark:text-amber-400" },
    { label: "Models", value: workspace?.model_count ?? 0, icon: BrainCircuit, color: "text-violet-500 dark:text-violet-400" },
  ];

  return (
    <div className="space-y-5">
      {/* Workspace Info Stats */}
      <div className="grid grid-cols-3 gap-3">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex flex-col items-center gap-1.5 rounded-xl border bg-card/60 p-4 text-center"
          >
            <stat.icon className={`h-4 w-4 ${stat.color}`} />
            <span className="text-xl font-semibold text-foreground">{stat.value}</span>
            <span className="text-[11px] text-muted-foreground">{stat.label}</span>
          </div>
        ))}
      </div>

      {/* Workspace Details */}
      <Card className="border-border/50 overflow-hidden">
        <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Workspace Details</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Basic information and visibility settings.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant={visibility === "public" ? "info" : "secondary"} className="text-[10px] px-1.5">
                {visibility === "public" ? (
                  <Globe className="h-3 w-3 mr-1" />
                ) : (
                  <Lock className="h-3 w-3 mr-1" />
                )}
                {visibility}
              </Badge>
            </div>
          </div>
        </div>
        <CardContent className="p-6 space-y-5">
          {/* Workspace Name */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">Name</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My Workspace"
              maxLength={256}
            />
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-muted-foreground">Visible to workspace members</p>
              <span className="text-[11px] text-muted-foreground tabular-nums">{name.length}/256</span>
            </div>
          </div>

          {/* Description */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">Description</label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this workspace for?"
              rows={3}
              maxLength={2000}
              className="resize-none"
            />
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-muted-foreground">Brief description for your team</p>
              <span className="text-[11px] text-muted-foreground tabular-nums">{description.length}/2000</span>
            </div>
          </div>

          {/* Visibility */}
          <div className="space-y-2.5">
            <label className="text-sm font-medium text-foreground">Visibility</label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setVisibility("private")}
                className={`flex items-center gap-3 rounded-xl border-2 p-3.5 text-left transition-all duration-200 ${
                  visibility === "private"
                    ? "border-foreground/20 bg-foreground/5"
                    : "border-border/50 hover:border-border hover:bg-muted/30"
                }`}
              >
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  visibility === "private" ? "bg-foreground/10" : "bg-muted"
                }`}>
                  <Lock className={`h-4 w-4 ${visibility === "private" ? "text-foreground" : "text-muted-foreground"}`} />
                </div>
                <div>
                  <p className={`text-sm font-medium ${visibility === "private" ? "text-foreground" : "text-muted-foreground"}`}>
                    Private
                  </p>
                  <p className="text-[11px] text-muted-foreground">Invite only</p>
                </div>
                {visibility === "private" && <Check className="ml-auto h-4 w-4 text-foreground" />}
              </button>
              <button
                type="button"
                onClick={() => setVisibility("public")}
                className={`flex items-center gap-3 rounded-xl border-2 p-3.5 text-left transition-all duration-200 ${
                  visibility === "public"
                    ? "border-foreground/20 bg-foreground/5"
                    : "border-border/50 hover:border-border hover:bg-muted/30"
                }`}
              >
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  visibility === "public" ? "bg-foreground/10" : "bg-muted"
                }`}>
                  <Globe className={`h-4 w-4 ${visibility === "public" ? "text-foreground" : "text-muted-foreground"}`} />
                </div>
                <div>
                  <p className={`text-sm font-medium ${visibility === "public" ? "text-foreground" : "text-muted-foreground"}`}>
                    Public
                  </p>
                  <p className="text-[11px] text-muted-foreground">Anyone with link</p>
                </div>
                {visibility === "public" && <Check className="ml-auto h-4 w-4 text-foreground" />}
              </button>
            </div>
          </div>

          {/* Save */}
          <div className="flex items-center justify-between pt-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {saved && (
                <span className="flex items-center gap-1 text-emerald-500 dark:text-emerald-400 animate-in fade-in-0 slide-in-from-left-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Changes saved
                </span>
              )}
            </div>
            <Button onClick={handleSave} disabled={saving} size="sm">
              {saving ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="mr-1.5 h-3.5 w-3.5" />
              )}
              {saved ? "Saved" : "Save Changes"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Workspace ID */}
      <Card className="border-border/50 overflow-hidden">
        <CardContent className="p-6">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Workspace ID</p>
              <p className="text-xs text-muted-foreground">Unique identifier for API integrations</p>
            </div>
            <div className="flex items-center gap-2">
              <code className="text-xs font-mono text-muted-foreground bg-muted/60 px-3 py-1.5 rounded-lg border border-border/50">
                {(workspace?.id || slug).slice(0, 8)}...
              </code>
              <button
                onClick={copySlug}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-smooth"
                title="Copy full ID"
              >
                {copied ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
