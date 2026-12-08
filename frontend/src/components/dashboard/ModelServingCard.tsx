"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Key, Loader2, Plus, Radio, Trash2 } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Section, Group, Notice, TextInput, CodeBlock } from "@/components/workbench";

interface ModelServingProps {
  modelId: string;
  modelName: string;
  isDeployed: boolean;
  slug: string;
  /** Shown when the model is not deployed yet (the page's Deploy button). */
  deployAction?: React.ReactNode;
}

/** The Deploy tab's serving sections: endpoint, API keys, example request, health check. */
export function ModelServing({ modelId, modelName, isDeployed, slug, deployAction }: ModelServingProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data: apiKeys = [] } = useQuery({
    queryKey: ["api-keys", slug],
    queryFn: () => apiClient.get<any[]>(`/workspaces/${slug}/api-keys`),
    enabled: isDeployed,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post(`/workspaces/${slug}/api-keys`, {
        body: {
          name: newKeyName || `${modelName} API Key`,
          model_id: modelId,
          permissions: ["predict"],
          rate_limit: 1000,
        },
      }),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["api-keys", slug] });
      setRevealedKey(data.raw_key);
      setNewKeyName("");
      setShowCreateForm(false);
      toast.success("API key created — copy it now, it won't be shown again!");
    },
    onError: (err: any) => toast.error(err.message || "Failed to create API key"),
  });

  const revokeMutation = useMutation({
    mutationFn: (keyId: string) => apiClient.delete(`/workspaces/${slug}/api-keys/${keyId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["api-keys", slug] });
      toast.success("API key revoked");
    },
    onError: (err: any) => toast.error(err.message || "Failed to revoke key"),
  });

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("Copied to clipboard");
  };

  const serveEndpoint = `${typeof window !== "undefined" ? window.location.origin : ""}/api/v1/models/${modelId}/serve`;

  const exampleCurl = `curl -X POST "${serveEndpoint}" \\
  -H "Authorization: Bearer gfk_your_key_here" \\
  -H "Content-Type: application/json" \\
  -d '{"features": {"feature_1": 5.1, "feature_2": 3.5}}'`;

  if (!isDeployed) {
    return (
      <Section title="Serving API" tour="serving-not-deployed">
        <Notice tone="info" title="Not deployed" action={deployAction}>
          Deploy this model to get a serving endpoint and API keys.
        </Notice>
      </Section>
    );
  }

  return (
    <>
      <Section
        tour="serving-endpoint"
        title="Serving API"
        actions={<span className="inline-flex items-center gap-1 text-subhead font-medium text-success"><Radio className="h-3.5 w-3.5" aria-hidden />Deployed</span>}
      >
        <Group rows>
          <div className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block text-subhead text-muted-foreground">Endpoint</span>
              <code className="block break-all font-mono text-callout text-foreground">POST {serveEndpoint}</code>
            </span>
            <Button variant="ghost" size="sm" onClick={() => copyToClipboard(`POST ${serveEndpoint}`)}>
              <Copy className="h-3.5 w-3.5" />
              Copy
            </Button>
          </div>
          <div className="px-4 py-2.5" data-tour="serving-health">
            <span className="block text-subhead text-muted-foreground">Health check</span>
            <code className="block break-all font-mono text-callout text-foreground">GET /api/v1/models/{modelId}/serve/health</code>
            <span className="mt-0.5 block text-subhead text-muted-foreground">
              Needs the same API key. Predictions are limited to the key&apos;s hourly rate limit.
            </span>
          </div>
        </Group>
      </Section>

      <Section
        tour="serving-keys"
        title="API keys"
        actions={
          <Button variant="secondary" size="sm" data-tour="serving-key-new" onClick={() => setShowCreateForm(!showCreateForm)}>
            <Plus className="h-3.5 w-3.5" />
            New key
          </Button>
        }
      >
        {showCreateForm && (
          <div className="flex max-w-lg items-center gap-2">
            <TextInput
              placeholder="Key name (optional)"
              aria-label="Key name"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
            />
            <Button variant="primary" size="sm" data-tour="serving-key-create" onClick={() => createMutation.mutate()} disabled={createMutation.isPending}>
              {createMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {createMutation.isPending ? "Creating…" : "Create"}
            </Button>
          </div>
        )}

        {revealedKey && (
          <Notice
            tone="warning"
            title="Copy this key now — it won't be shown again"
            action={
              <Button variant="ghost" size="icon-sm" aria-label="Copy the key" onClick={() => copyToClipboard(revealedKey)}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
            }
          >
            <code className="break-all font-mono text-foreground">{revealedKey}</code>
          </Notice>
        )}

        {apiKeys.length === 0 && !showCreateForm ? (
          <p className="text-subhead text-muted-foreground">No API keys yet. Create one to start making predictions.</p>
        ) : apiKeys.length > 0 && (
          <Group rows tour="serving-key-list">
            {apiKeys.map((key: any) => (
              <div key={key.id} className="flex items-center gap-3 px-4 py-2.5">
                <Key className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-callout font-medium">{key.name}</span>
                  <span className="block text-subhead tabular-nums text-muted-foreground">
                    {key.key_prefix}… · {key.rate_limit}/hr
                    {key.last_used_at && ` · Last used ${formatDate(key.last_used_at)}`}
                  </span>
                </span>
                <Button variant="ghost" size="icon-sm" aria-label="Copy the key prefix" className="text-muted-foreground"
                  onClick={() => copyToClipboard(`${key.key_prefix}...`)}>
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Revoke ${key.name}`}
                  data-tour="serving-key-revoke"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => {
                    if (confirm("Revoke this API key?")) {
                      revokeMutation.mutate(key.id);
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </Group>
        )}
      </Section>

      <Section
        tour="serving-example"
        title="Example request"
        actions={
          <Button variant="ghost" size="sm" onClick={() => copyToClipboard(exampleCurl)}>
            <Copy className="h-3.5 w-3.5" />
            Copy
          </Button>
        }
      >
        <CodeBlock code={exampleCurl} />
      </Section>
    </>
  );
}
