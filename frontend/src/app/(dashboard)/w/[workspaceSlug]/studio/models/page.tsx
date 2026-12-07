"use client";

import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, FlaskConical, Clock, CheckCircle2, XCircle, AlertCircle } from "lucide-react";
import { formatDate } from "@/lib/utils";

const statusConfig: Record<string, { icon: any; color: string; badge: string }> = {
  completed: { icon: CheckCircle2, color: "text-success", badge: "success" as const },
  running: { icon: Clock, color: "text-info", badge: "info" as const },
  failed: { icon: XCircle, color: "text-destructive", badge: "destructive" as const },
  pending: { icon: AlertCircle, color: "text-warning", badge: "warning" as const },
};

export default function ModelsPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;

  const { data, isLoading } = useQuery({
    queryKey: ["models", slug],
    queryFn: () => apiClient.get<{ data: any[] }>(`/workspaces/${slug}/models`),
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Models
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Train and manage ML models
          </p>
        </div>
        <Button onClick={() => router.push(`/w/${slug}/studio/models/train`)}>
          <Plus className="mr-2 h-4 w-4" />
          Train
        </Button>
      </div>

      {/* Model Grid */}
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-48 rounded-xl border bg-card animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {data?.data?.map((model: any) => {
            const status = statusConfig[model.status] || statusConfig.pending;
            const StatusIcon = status.icon;
            return (
              <Card
                key={model.id}
                className="cursor-pointer transition-smooth hover:border-foreground/20 hover:shadow-md group"
                onClick={() => router.push(`/w/${slug}/studio/models/${model.id}`)}
              >
                <CardContent className="p-6">
                  <div className="flex items-start justify-between mb-4">
                    <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center group-hover:bg-foreground/5 transition-smooth">
                      <FlaskConical className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <Badge variant={status.badge as any}>
                      <StatusIcon className={`h-3 w-3 mr-1 ${status.color}`} />
                      {model.status}
                    </Badge>
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-foreground truncate">
                        {model.name}
                      </h3>
                      <span className="text-xs text-muted-foreground">
                        v{model.version}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {model.algorithm.replace(/_/g, " ")} &middot; {model.task}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
                    <span>Target: {model.target_column}</span>
                    <span>{formatDate(model.created_at)}</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}

          {data?.data?.length === 0 && (
            <div className="col-span-full">
              <Card>
                <CardContent className="p-12 text-center">
                  <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-4">
                    <FlaskConical className="h-6 w-6 text-muted-foreground" />
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    No models yet
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Train your first model to get started
                  </p>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
