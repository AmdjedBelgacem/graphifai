"use client";

import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, Database, Clock, CheckCircle2, XCircle, AlertCircle } from "lucide-react";
import { formatBytes, formatDate } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";

const statusConfig: Record<string, { icon: any; color: string; badge: string }> = {
  completed: { icon: CheckCircle2, color: "text-success", badge: "success" as const },
  running: { icon: Clock, color: "text-info", badge: "info" as const },
  failed: { icon: XCircle, color: "text-destructive", badge: "destructive" as const },
  pending: { icon: AlertCircle, color: "text-warning", badge: "warning" as const },
};

export default function DataPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const { canUploadData } = usePermissions();

  const { data, isLoading } = useQuery({
    queryKey: ["datasets", slug],
    queryFn: () =>
      apiClient.get<{ data: any[]; meta: any }>(`/workspaces/${slug}/datasets`),
    refetchInterval: (query) => {
      const hasRunning = query.state.data?.data?.some(
        (d: any) => d.status === "running" || d.status === "pending"
      );
      return hasRunning ? 3000 : false;
    },
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Datasets
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Upload and manage your training data
          </p>
        </div>
        {canUploadData && (
          <Button onClick={() => router.push(`/w/${slug}/studio/data/upload`)}>
            <Plus className="mr-2 h-4 w-4" />
            Upload
          </Button>
        )}
      </div>

      {/* Dataset Grid */}
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-48 rounded-xl border bg-card animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {data?.data?.map((dataset: any) => {
            const status = statusConfig[dataset.status] || statusConfig.pending;
            const StatusIcon = status.icon;
            return (
              <Card
                key={dataset.id}
                className="cursor-pointer transition-smooth hover:border-foreground/20 hover:shadow-md group"
                onClick={() => router.push(`/w/${slug}/studio/data/${dataset.id}`)}
              >
                <CardContent className="p-6">
                  <div className="flex items-start justify-between mb-4">
                    <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center group-hover:bg-foreground/5 transition-smooth">
                      <Database className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <Badge variant={status.badge as any}>
                      <StatusIcon className={`h-3 w-3 mr-1 ${status.color}`} />
                      {dataset.status}
                    </Badge>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-foreground truncate">
                      {dataset.name}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1 truncate">
                      {dataset.original_filename}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
                    <span>{formatBytes(dataset.file_size_bytes)}</span>
                    <span>{formatDate(dataset.created_at)}</span>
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
                    <Database className="h-6 w-6 text-muted-foreground" />
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    No datasets yet
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Upload your first dataset to get started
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
