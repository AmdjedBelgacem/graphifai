"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { toast } from "sonner";
import {
  Key,
  Copy,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Clock,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/utils";

interface ModelServingCardProps {
  modelId: string;
  modelName: string;
  isDeployed: boolean;
  slug: string;
}

export function ModelServingCard({
  modelId,
  modelName,
  isDeployed,
  slug,
}: ModelServingCardProps) {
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
    mutationFn: (keyId: string) =>
      apiClient.delete(`/workspaces/${slug}/api-keys/${keyId}`),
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

  return (
    <Card className="border-border/60">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-[15px] font-semibold flex items-center gap-2">
            <Key className="h-4 w-4 text-primary" />
            Model Serving API
          </CardTitle>
          {isDeployed ? (
            <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px]">
              <CheckCircle2 className="mr-1 h-3 w-3" />
              DEPLOYED
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[10px] text-muted-foreground">
              NOT DEPLOYED
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {isDeployed ? (
          <>
            <div className="rounded-lg bg-muted/30 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-muted-foreground">Endpoint</p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[10px]"
                  onClick={() => copyToClipboard(`POST ${serveEndpoint}`)}
                >
                  <Copy className="mr-1 h-3 w-3" />
                  Copy
                </Button>
              </div>
              <code className="text-[12px] font-mono text-foreground break-all block">
                POST {serveEndpoint}
              </code>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-semibold">API Keys</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-[11px]"
                  onClick={() => setShowCreateForm(!showCreateForm)}
                >
                  <Plus className="mr-1 h-3 w-3" />
                  New Key
                </Button>
              </div>

              {showCreateForm && (
                <div className="flex gap-2">
                  <Input
                    placeholder="Key name (optional)"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    className="h-8 text-[12px]"
                  />
                  <Button
                    size="sm"
                    className="h-8 text-[11px] shrink-0"
                    onClick={() => createMutation.mutate()}
                    disabled={createMutation.isPending}
                  >
                    {createMutation.isPending ? "Creating..." : "Create"}
                  </Button>
                </div>
              )}

              {revealedKey && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
                  <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    Copy this key now — it won&apos;t be shown again:
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="text-[11px] font-mono text-foreground break-all flex-1">
                      {revealedKey}
                    </code>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 shrink-0"
                      onClick={() => copyToClipboard(revealedKey)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}

              {apiKeys.length === 0 && !showCreateForm && (
                <p className="text-[11px] text-muted-foreground text-center py-2">
                  No API keys yet. Create one to start making predictions.
                </p>
              )}

              {apiKeys.map((key: any) => (
                <div
                  key={key.id}
                  className="flex items-center justify-between rounded-lg border border-border/40 p-2.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Key className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium truncate">{key.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {key.key_prefix}... &middot; {key.rate_limit}/hr
                        {key.last_used_at && ` \u2022 Last used ${formatDate(key.last_used_at)}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                      onClick={() => copyToClipboard(`${key.key_prefix}...`)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-red-500"
                      onClick={() => {
                        if (confirm("Revoke this API key?")) {
                          revokeMutation.mutate(key.id);
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-lg bg-muted/30 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-muted-foreground">Example (cURL)</p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[10px]"
                  onClick={() => copyToClipboard(exampleCurl)}
                >
                  <Copy className="mr-1 h-3 w-3" />
                  Copy
                </Button>
              </div>
              <pre className="text-[10px] font-mono text-foreground whitespace-pre-wrap break-all">
                {exampleCurl}
              </pre>
            </div>

            <div className="rounded-lg bg-muted/30 p-3 space-y-2">
              <p className="text-[11px] font-semibold text-muted-foreground">Health Check</p>
              <code className="text-[11px] font-mono text-foreground">
                GET /api/v1/models/{modelId}/serve/health
              </code>
              <p className="text-[11px] text-muted-foreground">
                Needs the same API key. Predictions are limited to the key&apos;s hourly rate limit.
              </p>
            </div>
          </>
        ) : (
          <div className="text-center py-6 space-y-3">
            <p className="text-[12px] text-muted-foreground">
              Deploy this model to get a serving endpoint and API keys.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.location.reload()}
            >
              Deploy model first
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
