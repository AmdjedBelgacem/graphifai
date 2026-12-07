"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/authStore";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { apiClient } from "@/lib/api-client";
import { useState, useEffect, useCallback } from "react";
import { Eye, EyeOff, Check, Loader2, Plus, Trash2, Star, X } from "lucide-react";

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

export default function ProfilePage() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);

  const [configs, setConfigs] = useState<LLMConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newBaseUrl, setNewBaseUrl] = useState(DEFAULT_BASE_URL);
  const [newApiKey, setNewApiKey] = useState("");
  const [newModel, setNewModel] = useState(DEFAULT_MODEL);
  const [showNewKey, setShowNewKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const fetchConfigs = useCallback(async () => {
    try {
      const data = await apiClient.get<LLMConfig[]>("/auth/me/llm/configs");
      setConfigs(data);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { fetchConfigs(); }, [fetchConfigs]);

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
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const deleteConfig = async (id: string) => {
    await apiClient.delete(`/auth/me/llm/configs/${id}`);
    setConfigs(configs.filter((c) => c.id !== id));
  };

  return (
    <div className="mx-auto max-w-lg space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Profile</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your account settings</p>
      </div>

      <Card>
        <CardContent className="p-6 space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">Display Name</label>
            <Input defaultValue={user?.displayName || ""} />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">Email</label>
            <Input defaultValue={user?.email || ""} disabled />
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-sm font-medium text-foreground">Theme</span>
            <ThemeToggle />
          </div>
          <Button className="w-full">Save Changes</Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-foreground">LLM Providers</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Add API keys for different providers. Use the default config or switch per workspace.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowAddForm(!showAddForm)}
              className="shrink-0"
            >
              {showAddForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4 mr-1" />}
              {showAddForm ? "Cancel" : "Add"}
            </Button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              {configs.length > 0 && (
                <div className="space-y-2">
                  {configs.map((cfg) => (
                    <div
                      key={cfg.id}
                      className="flex items-center gap-3 rounded-xl border p-3 transition-smooth"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground truncate">{cfg.name}</span>
                          {cfg.is_default && (
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-primary bg-primary/10 px-1.5 py-0.5 rounded">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">{cfg.model}</p>
                        <p className="text-xs text-muted-foreground/60 truncate">{cfg.base_url}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {!cfg.is_default && (
                          <button
                            onClick={async () => {
                              await apiClient.patch("/auth/me/llm", { body: {} });
                              // set as default by updating configs
                            }}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-smooth"
                            title="Set as default"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => deleteConfig(cfg.id)}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-smooth"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {configs.length === 0 && !showAddForm && (
                <div className="text-center py-6 text-xs text-muted-foreground">
                  No LLM providers configured. Click &quot;Add&quot; to get started.
                </div>
              )}

              {showAddForm && (
                <div className="rounded-xl border p-4 space-y-3 bg-muted/20">
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-foreground">Name</label>
                    <Input
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. NVIDIA DeepSeek"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-foreground">Base URL</label>
                    <Input
                      value={newBaseUrl}
                      onChange={(e) => setNewBaseUrl(e.target.value)}
                      placeholder="https://integrate.api.nvidia.com/v1"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-foreground">API Key</label>
                    <div className="relative">
                      <Input
                        type={showNewKey ? "text" : "password"}
                        value={newApiKey}
                        onChange={(e) => setNewApiKey(e.target.value)}
                        placeholder="nvapi-..."
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewKey(!showNewKey)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        {showNewKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-foreground">Model</label>
                    <Input
                      value={newModel}
                      onChange={(e) => setNewModel(e.target.value)}
                      placeholder="deepseek-ai/deepseek-v4-pro"
                    />
                  </div>
                  <Button onClick={addConfig} disabled={saving} className="w-full" size="sm">
                    {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                    {justSaved ? <Check className="h-4 w-4 mr-2" /> : null}
                    {justSaved ? "Added" : "Add Provider"}
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
