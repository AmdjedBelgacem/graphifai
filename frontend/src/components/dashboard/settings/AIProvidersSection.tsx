"use client";

import { useState, useEffect, useCallback } from "react";
import { Eye, EyeOff, KeyRound, Loader2, Plus, Star, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MainPane, Section, Group, Field, TextInput, EmptyState, Tag } from "@/components/workbench";
import type { Back } from "./GeneralSection";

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
  { name: "NVIDIA DeepSeek V4", base_url: "https://integrate.api.nvidia.com/v1", model: "deepseek-ai/deepseek-v4-pro", key_url: "https://build.nvidia.com/" },
  { name: "NVIDIA DeepSeek R1", base_url: "https://integrate.api.nvidia.com/v1", model: "deepseek-ai/deepseek-r1", key_url: "https://build.nvidia.com/" },
  { name: "OpenAI GPT-4o", base_url: "https://api.openai.com/v1", model: "gpt-4o", key_url: "https://platform.openai.com/api-keys" },
  { name: "xAI Grok", base_url: "https://api.x.ai/v1", model: "grok-3", key_url: "https://console.x.ai/" },
];

export function AIProvidersSection({ back }: { back: Back }) {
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
      setConfigs(Array.isArray(data) ? data : []);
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
    <MainPane
      title="AI providers"
      meta="Your own API keys for dataset summaries and chat. Any OpenAI-compatible endpoint works."
      back={back}
      actions={
        <Button size="sm" variant={showAddForm ? "ghost" : "primary"} onClick={() => setShowAddForm(!showAddForm)} data-tour="settings-ai-toggle">
          {showAddForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          {showAddForm ? "Cancel" : "Add provider"}
        </Button>
      }
    >
      {showAddForm && (
        <Section tour="settings-ai-form" title="New provider" description="Your key is stored securely and only used for LLM inference.">
          <Group padded className="max-w-2xl">
            <div className="grid gap-4 @xl:grid-cols-2">
              <Field label="Name" htmlFor="llm-name">
                <TextInput id="llm-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. NVIDIA DeepSeek" />
              </Field>
              <Field label="Model" htmlFor="llm-model">
                <TextInput id="llm-model" value={newModel} onChange={(e) => setNewModel(e.target.value)} placeholder="deepseek-ai/deepseek-v4-pro" />
              </Field>
              <Field label="Base URL" htmlFor="llm-url" className="@xl:col-span-2">
                <TextInput
                  id="llm-url"
                  value={newBaseUrl}
                  onChange={(e) => setNewBaseUrl(e.target.value)}
                  placeholder="https://integrate.api.nvidia.com/v1"
                  className="font-mono"
                />
              </Field>
              <Field label="API key" htmlFor="llm-key" className="@xl:col-span-2">
                <div className="relative">
                  <TextInput
                    id="llm-key"
                    type={showNewKey ? "text" : "password"}
                    value={newApiKey}
                    onChange={(e) => setNewApiKey(e.target.value)}
                    placeholder="nvapi-…"
                    autoComplete="off"
                    className="pr-9 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewKey(!showNewKey)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={showNewKey ? "Hide key" : "Show key"}
                  >
                    {showNewKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setShowAddForm(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={addConfig} data-tour="settings-ai-form-add" disabled={saving || !newName.trim() || !newApiKey.trim()}>
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Add provider
              </Button>
            </div>
          </Group>
        </Section>
      )}

      <Section tour="settings-ai-providers" title="Providers" description="The default one is used for summaries and chat.">
        <Group rows>
          {loading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-10 rounded-[8px]" />
              <Skeleton className="h-10 rounded-[8px]" />
            </div>
          ) : configs.length === 0 ? (
            <EmptyState
              icon={KeyRound}
              title="No providers yet"
              description="Add one to get AI summaries of your data and to chat with a dataset."
              action={
                !showAddForm && (
                  <Button size="sm" variant="secondary" onClick={() => setShowAddForm(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    Add provider
                  </Button>
                )
              }
            />
          ) : (
            configs.map((cfg) => (
              <div key={cfg.id} className="flex items-center gap-3 px-4 py-2.5">
                <KeyRound className={cfg.is_default ? "h-4 w-4 shrink-0 text-primary" : "h-4 w-4 shrink-0 text-muted-foreground"} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-callout font-medium text-foreground">{cfg.name}</span>
                    {cfg.is_default && (
                      <Tag tone="primary">
                        <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                        Default
                      </Tag>
                    )}
                  </div>
                  <p className="truncate text-subhead text-muted-foreground">{cfg.model}</p>
                  <p className="truncate font-mono text-[11px] text-muted-foreground">{cfg.base_url}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {!cfg.is_default && (
                    <Button size="sm" variant="ghost" onClick={() => setDefault(cfg.id)} title="Set as default">
                      <Star className="h-3.5 w-3.5" />
                      <span className="hidden @xl:inline">Make default</span>
                    </Button>
                  )}
                  <Button size="icon-sm" variant="ghost" onClick={() => setDeleteId(cfg.id)} aria-label={`Remove ${cfg.name}`} className="text-destructive">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </Group>
      </Section>

      <Section tour="settings-ai-presets" title="Quick setup" description="Fills in the form for a known provider; you add the key.">
        <Group rows>
          {PRESETS.map((p) => (
            <div key={p.name} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-callout text-foreground">{p.name}</p>
                <p className="truncate text-subhead text-muted-foreground">{p.model}</p>
              </div>
              <a href={p.key_url} target="_blank" rel="noopener noreferrer" className="hidden shrink-0 text-subhead text-link hover:underline @xl:inline">
                Get a key
              </a>
              <Button size="sm" variant="secondary" onClick={() => applyPreset(p)}>
                Use
              </Button>
            </div>
          ))}
        </Group>
      </Section>

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Remove Provider"
        description="This will remove the API key and configuration. You can re-add it at any time."
        confirmLabel="Remove"
        confirmVariant="destructive"
        onConfirm={deleteConfig}
      />
    </MainPane>
  );
}
