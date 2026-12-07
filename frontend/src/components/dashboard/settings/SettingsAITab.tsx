"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { apiClient } from "@/lib/api-client";
import {
  Eye,
  EyeOff,
  Check,
  Loader2,
  Plus,
  Trash2,
  Star,
  X,
  KeyRound,
  Sparkles,
  ExternalLink,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

interface LLMConfig {
  id: string;
  name: string;
  base_url: string;
  api_key: string;
  model: string;
  is_default: boolean;
}

const DEFAULT_BASE_URL = "https://integrate.api.nvidia.com/v1";
const DEFAULT_MODEL = "deepseek-ai/deepseek-v4-pro";

const PRESETS = [
  {
    name: "NVIDIA DeepSeek V4",
    base_url: "https://integrate.api.nvidia.com/v1",
    model: "deepseek-ai/deepseek-v4-pro",
    key_url: "https://build.nvidia.com/",
    color: "from-violet-500/10 to-blue-500/10 border-violet-500/20",
    icon: Sparkles,
  },
  {
    name: "NVIDIA DeepSeek R1",
    base_url: "https://integrate.api.nvidia.com/v1",
    model: "deepseek-ai/deepseek-r1",
    key_url: "https://build.nvidia.com/",
    color: "from-cyan-500/10 to-blue-500/10 border-cyan-500/20",
    icon: Zap,
  },
  {
    name: "OpenAI GPT-4o",
    base_url: "https://api.openai.com/v1",
    model: "gpt-4o",
    key_url: "https://platform.openai.com/api-keys",
    color: "from-emerald-500/10 to-teal-500/10 border-emerald-500/20",
    icon: Sparkles,
  },
  {
    name: "xAI Grok",
    base_url: "https://api.x.ai/v1",
    model: "grok-3",
    key_url: "https://console.x.ai/",
    color: "from-amber-500/10 to-orange-500/10 border-amber-500/20",
    icon: Zap,
  },
];

export function SettingsAITab() {
  const [configs, setConfigs] = useState<LLMConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newBaseUrl, setNewBaseUrl] = useState(DEFAULT_BASE_URL);
  const [newApiKey, setNewApiKey] = useState("");
  const [newModel, setNewModel] = useState(DEFAULT_MODEL);
  const [showNewKey, setShowNewKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const fetchConfigs = useCallback(async () => {
    try {
      const data = await apiClient.get<LLMConfig[]>("/auth/me/llm/configs");
      setConfigs(data);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchConfigs();
  }, [fetchConfigs]);

  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    setNewName(preset.name);
    setNewBaseUrl(preset.base_url);
    setNewModel(preset.model);
    setShowAddForm(true);
  };

  const addConfig = async () => {
    if (!newName.trim() || !newApiKey.trim() || !newBaseUrl.trim() || !newModel.trim()) return;
    setSaving(true);
    try {
      const created = await apiClient.post<LLMConfig>("/auth/me/llm/configs", {
        body: {
          name: newName,
          base_url: newBaseUrl,
          api_key: newApiKey,
          model: newModel,
          is_default: configs.length === 0,
        },
      });
      setConfigs([...configs, created]);
      setNewName("");
      setNewApiKey("");
      setNewModel(DEFAULT_MODEL);
      setNewBaseUrl(DEFAULT_BASE_URL);
      setShowAddForm(false);
      toast.success("Provider added");
    } catch {
      toast.error("Failed to add provider");
    } finally {
      setSaving(false);
    }
  };

  const setDefault = async (id: string) => {
    try {
      await apiClient.patch(`/auth/me/llm/configs/${id}`);
      setConfigs(configs.map((c) => ({ ...c, is_default: c.id === id })));
      toast.success("Default provider updated");
    } catch {
      toast.error("Failed to update default");
    }
  };

  const deleteConfig = async () => {
    if (!deleteId) return;
    try {
      await apiClient.delete(`/auth/me/llm/configs/${deleteId}`);
      setConfigs(configs.filter((c) => c.id !== deleteId));
      setDeleteId(null);
      toast.success("Provider removed");
    } catch {
      toast.error("Failed to remove provider");
    }
  };

  return (
    <div className="space-y-5">
      {/* Quick Presets */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <Sparkles className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-medium text-foreground">Quick Setup</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {PRESETS.map((p) => (
            <button
              key={p.name}
              onClick={() => applyPreset(p)}
              className={`flex items-center gap-3 rounded-xl border bg-gradient-to-br ${p.color} px-4 py-3.5 text-left text-sm transition-all duration-200 hover:shadow-sm hover:scale-[1.01] active:scale-[0.99] group`}
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-background/60 backdrop-blur-sm">
                <p.icon className="h-4 w-4 text-foreground/70" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="font-medium text-foreground block">{p.name}</span>
                <span className="text-[11px] text-muted-foreground truncate block">{p.model}</span>
              </div>
              <ExternalLink className="h-3.5 w-3.5 text-muted-foreground/40 opacity-0 group-hover:opacity-100 transition-smooth shrink-0" />
            </button>
          ))}
        </div>
      </div>

      {/* Provider List */}
      <Card className="border-border/50 overflow-hidden">
        <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-muted-foreground" />
              <h3 className="text-sm font-medium text-foreground">Providers</h3>
              {configs.length > 0 && (
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  {configs.length}
                </Badge>
              )}
            </div>
            <Button
              size="sm"
              variant={showAddForm ? "ghost" : "outline"}
              onClick={() => setShowAddForm(!showAddForm)}
              className="h-8 text-xs"
            >
              {showAddForm ? (
                <X className="h-3.5 w-3.5" />
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Add Provider
                </>
              )}
            </Button>
          </div>
        </div>
        <CardContent className="p-6 space-y-4">
          {loading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              {/* Add Form */}
              {showAddForm && (
                <div className="rounded-xl border border-dashed border-border/60 p-5 space-y-4 bg-muted/10 animate-in slide-in-from-top-2 fade-in-0 duration-200">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-foreground">Name</label>
                      <Input
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="e.g. NVIDIA DeepSeek"
                        className="h-9 text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-foreground">Model</label>
                      <Input
                        value={newModel}
                        onChange={(e) => setNewModel(e.target.value)}
                        placeholder="deepseek-ai/deepseek-v4-pro"
                        className="h-9 text-sm"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Base URL</label>
                    <Input
                      value={newBaseUrl}
                      onChange={(e) => setNewBaseUrl(e.target.value)}
                      placeholder="https://integrate.api.nvidia.com/v1"
                      className="h-9 text-sm font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">API Key</label>
                    <div className="relative">
                      <Input
                        type={showNewKey ? "text" : "password"}
                        value={newApiKey}
                        onChange={(e) => setNewApiKey(e.target.value)}
                        placeholder="nvapi-..."
                        className="h-9 text-sm font-mono pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewKey(!showNewKey)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-smooth"
                      >
                        {showNewKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Your key is stored securely and only used for LLM inference.
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAddForm(false)}
                      className="h-8 text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={addConfig}
                      disabled={saving || !newName.trim() || !newApiKey.trim()}
                      size="sm"
                      className="h-8 text-xs"
                    >
                      {saving && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
                      Add Provider
                    </Button>
                  </div>
                </div>
              )}

              {/* Config List */}
              {configs.length > 0 ? (
                <div className="space-y-2">
                  {configs.map((cfg) => (
                    <div
                      key={cfg.id}
                      className={`group relative flex items-center gap-3 rounded-xl border p-3.5 transition-all duration-200 hover:shadow-sm ${
                        cfg.is_default
                          ? "border-primary/20 bg-primary/[0.02]"
                          : "border-border/50 hover:border-border"
                      }`}
                    >
                      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        cfg.is_default ? "bg-primary/10" : "bg-muted"
                      }`}>
                        <KeyRound className={`h-4.5 w-4.5 ${cfg.is_default ? "text-primary" : "text-muted-foreground"}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground truncate">
                            {cfg.name}
                          </span>
                          {cfg.is_default && (
                            <Badge variant="default" className="text-[10px] px-1.5 py-0 gap-0.5">
                              <Star className="h-2.5 w-2.5 fill-current" />
                              Default
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">{cfg.model}</p>
                        <p className="text-[11px] text-muted-foreground/50 font-mono truncate mt-0.5">
                          {cfg.base_url}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-smooth">
                        {!cfg.is_default && (
                          <button
                            onClick={() => setDefault(cfg.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-amber-500 hover:bg-amber-500/10 transition-smooth"
                            title="Set as default"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => setDeleteId(cfg.id)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-smooth"
                          title="Remove provider"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {/* Always-visible on mobile */}
                      <div className="flex items-center gap-1 shrink-0 md:hidden opacity-100">
                        {!cfg.is_default && (
                          <button
                            onClick={() => setDefault(cfg.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => setDeleteId(cfg.id)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : !showAddForm ? (
                <div className="text-center py-10 space-y-2">
                  <div className="flex h-12 w-12 mx-auto items-center justify-center rounded-2xl bg-muted/60">
                    <KeyRound className="h-5 w-5 text-muted-foreground/60" />
                  </div>
                  <p className="text-sm text-muted-foreground">No providers configured yet</p>
                  <p className="text-xs text-muted-foreground/60">
                    Add a provider to enable AI-powered data analysis and summaries.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setShowAddForm(true)}
                    className="mt-2"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Add Provider
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Remove Provider"
        description="This will remove the API key and configuration. You can re-add it at any time."
        confirmLabel="Remove"
        confirmVariant="destructive"
        onConfirm={deleteConfig}
      />
    </div>
  );
}
