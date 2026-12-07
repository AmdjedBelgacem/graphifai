"use client";

import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { RotateCcw, Clock, ChevronRight } from "lucide-react";
import { formatDate } from "@/lib/utils";

export default function ModelVersionsPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const modelId = params.modelId as string;

  const { data: versions, isLoading } = useQuery({
    queryKey: ["model-versions", modelId],
    queryFn: () =>
      apiClient.get<any[]>(`/workspaces/${slug}/models/${modelId}/versions`),
  });

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <button
          onClick={() => router.push(`/w/${slug}/studio/models`)}
          className="hover:text-foreground transition-smooth"
        >
          Models
        </button>
        <ChevronRight className="h-3.5 w-3.5" />
        <button
          onClick={() => router.push(`/w/${slug}/studio/models/${modelId}`)}
          className="hover:text-foreground transition-smooth"
        >
          Model
        </button>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="text-foreground font-medium">Versions</span>
      </nav>

      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Version History
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Track changes and rollbacks for this model
        </p>
      </div>

      {/* Version List */}
      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 rounded-xl border bg-card animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {versions?.map((v: any) => (
            <Card
              key={v.id}
              className="cursor-pointer transition-smooth hover:border-foreground/20 hover:shadow-sm"
              onClick={() => router.push(`/w/${slug}/studio/models/${v.id}`)}
            >
              <CardContent className="flex items-center justify-between p-4">
                <div className="flex items-center gap-4">
                  <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center">
                    <RotateCcw className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      {v.name} v{v.version}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {v.algorithm} &middot; {formatDate(v.created_at)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {v.is_deployed && (
                    <Badge variant="success" className="text-xs">
                      Deployed
                    </Badge>
                  )}
                  <Badge variant={
                    v.status === "completed"
                      ? "success"
                      : v.status === "failed"
                        ? "destructive"
                        : "secondary"
                  }>
                    {v.status}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          ))}

          {versions?.length === 0 && (
            <Card>
              <CardContent className="p-12 text-center">
                <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-4">
                  <RotateCcw className="h-6 w-6 text-muted-foreground" />
                </div>
                <p className="text-sm font-medium text-foreground">
                  No version history
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Version history will appear here after training
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
