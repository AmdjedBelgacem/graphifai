"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { useAuthStore } from "@/stores/authStore";
import { MobileBottomNav } from "@/components/dashboard/MobileBottomNav";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Database,
  FlaskConical,
  BarChart3,
  Upload,
  Plus,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  Users,
} from "lucide-react";
import { useMemo } from "react";
import { formatBytes } from "@/lib/utils";

interface WorkspaceData {
  name: string;
  description: string | null;
  dataset_count: number;
  model_count: number;
  member_count: number;
  prediction_count: number;
  data_processed_bytes: number;
}

interface Model {
  id: string;
  name: string;
  status: string;
  algorithm: string;
  task: string;
  target_column: string;
  created_at: string;
}

interface Dataset {
  id: string;
  name: string;
  status: string;
  created_at: string;
}

function timeAgo(date: string | undefined | null): string {
  if (!date) return "just now";
  const parsed = new Date(date);
  if (isNaN(parsed.getTime())) return "just now";
  const seconds = Math.floor((Date.now() - parsed.getTime()) / 1000);
  if (seconds < 60) return seconds + "s ago";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + "m ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + "h ago";
  const days = Math.floor(hours / 24);
  return days + "d ago";
}

export default function StudioOverview() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const user = useAuthStore((s) => s.user);

  const { data: workspace, isLoading } = useQuery({
    queryKey: ["workspace", slug],
    queryFn: () => apiClient.get<WorkspaceData>("/workspaces/" + slug),
  });

  const { data: modelsData } = useQuery({
    queryKey: ["models", slug],
    queryFn: () => apiClient.get<{ data: Model[] }>("/workspaces/" + slug + "/models"),
  });

  const { data: datasetsData } = useQuery({
    queryKey: ["datasets", slug],
    queryFn: () => apiClient.get<{ data: Dataset[] }>("/workspaces/" + slug + "/datasets"),
  });

  const models = modelsData?.data ?? [];
  const datasets = datasetsData?.data ?? [];
  const ws = workspace;

  const activeRuns = useMemo(
    () => models.filter((m) => m.status === "running" || m.status === "pending").length,
    [models]
  );

  const completedModels = useMemo(
    () => models.filter((m) => m.status === "completed").length,
    [models]
  );

  const recentActivity = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      description: string;
      time: string;
      icon: React.ReactNode;
      iconBg: string;
    }> = [];

    models
      .filter((m) => m.status === "completed" || m.status === "running")
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 3)
      .forEach((m) => {
        const isComplete = m.status === "completed";
        items.push({
          id: "model-" + m.id,
          title: m.name,
          description: isComplete ? "Training completed" : "Training in progress",
          time: timeAgo(m.created_at),
          icon: isComplete ? (
            <CheckCircle2 className="h-4 w-4 text-success" />
          ) : (
            <Clock className="h-4 w-4 text-info" />
          ),
          iconBg: isComplete ? "bg-success/10" : "bg-info/10",
        });
      });

    datasets
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 2)
      .forEach((d) => {
        items.push({
          id: "dataset-" + d.id,
          title: d.name,
          description: d.status === "completed" ? "Dataset ready" : d.status,
          time: timeAgo(d.created_at),
          icon: <Database className="h-4 w-4 text-muted-foreground" />,
          iconBg: "bg-muted",
        });
      });

    return items.slice(0, 4);
  }, [models, datasets]);

  const stats = [
    {
      label: "Datasets",
      value: ws?.dataset_count ?? datasets.length,
      icon: Database,
      color: "text-muted-foreground",
    },
    {
      label: "Models",
      value: ws?.model_count ?? models.length,
      icon: FlaskConical,
      color: "text-muted-foreground",
    },
    {
      label: "Predictions",
      value: ws?.prediction_count ?? 0,
      icon: BarChart3,
      color: "text-muted-foreground",
    },
  ];

  if (isLoading) {
    return (
      <div className="dashboard-content space-y-8 p-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="stat-cards-grid">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}><CardContent className="p-6 space-y-3">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-20" />
              <Skeleton className="h-3 w-32" />
            </CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="dashboard-content space-y-8">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Studio Overview
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {ws?.description || "Data Science Studio"}
            </p>
          </div>
          <Link href={`/w/${slug}/studio/models/train`}>
            <Button className="hidden md:flex">
              <Plus className="mr-2 h-4 w-4" />
              Train Model
            </Button>
          </Link>
        </div>

        {/* Stats */}
        <div className="stat-cards-grid">
          {stats.map((stat) => (
            <Card key={stat.label}>
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">
                      {stat.label}
                    </p>
                    <p className="mt-1 text-3xl font-semibold tracking-tight text-foreground">
                      {stat.value}
                    </p>
                  </div>
                  <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center">
                    <stat.icon className={`h-5 w-5 ${stat.color}`} />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Quick Actions + Activity */}
        <div className="dashboard-bottom-grid">
          <Card>
            <CardContent className="p-6">
              <h3 className="text-sm font-medium text-muted-foreground mb-4">
                Quick Actions
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {[
                  {
                    label: "Upload Data",
                    icon: Upload,
                    href: `/w/${slug}/studio/data/upload`,
                  },
                  {
                    label: "Train Model",
                    icon: FlaskConical,
                    href: `/w/${slug}/studio/models/train`,
                  },
                  {
                    label: "Run Predictions",
                    icon: BarChart3,
                    href: `/w/${slug}/studio/predictions/new`,
                  },
                  {
                    label: "Invite Team",
                    icon: Users,
                    href: `/w/${slug}/members/invite`,
                  },
                ].map((action) => (
                  <Link
                    key={action.label}
                    href={action.href}
                    className="flex flex-col items-center gap-3 p-4 rounded-xl border border-border/50 hover:bg-accent transition-smooth group"
                  >
                    <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center group-hover:bg-foreground/5 transition-smooth">
                      <action.icon className="h-5 w-5 text-muted-foreground group-hover:text-foreground transition-smooth" />
                    </div>
                    <span className="text-xs font-medium text-muted-foreground group-hover:text-foreground transition-smooth">
                      {action.label}
                    </span>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              <div className="flex items-center justify-between px-6 py-4 border-b border-border/50">
                <h3 className="text-sm font-medium text-foreground">
                  Recent Activity
                </h3>
                <Link
                  href={`/w/${slug}/studio/models`}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground transition-smooth flex items-center gap-1"
                >
                  View all
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
              <div className="divide-y divide-border/50">
                {recentActivity.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <p className="text-sm text-muted-foreground">
                      No recent activity
                    </p>
                  </div>
                ) : (
                  recentActivity.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start gap-3 px-6 py-4"
                    >
                      <div
                        className={`h-8 w-8 rounded-lg ${item.iconBg} flex items-center justify-center shrink-0`}
                      >
                        {item.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground truncate">
                          {item.title}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {item.description}
                        </p>
                      </div>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {item.time}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
      <MobileBottomNav slug={slug} section="studio" />
    </>
  );
}
