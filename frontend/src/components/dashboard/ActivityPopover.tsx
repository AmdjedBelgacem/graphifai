"use client";

import { useRef, useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Loader2, Database, BarChart3, MessageSquare, Clock, ChevronRight } from "lucide-react";

interface RecentItem {
  id: string;
  label: string;
  type: "dataset" | "model" | "prediction";
  timestamp: string;
  status?: string;
}

export function ActivityPopover({ open, onClose }: { open: boolean; onClose: () => void }) {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const ref = useRef<HTMLDivElement>(null);

  const { data: datasets } = useQuery({
    queryKey: ["recent-datasets", slug],
    queryFn: () =>
      apiClient.get<{ data: any[] }>(`/workspaces/${slug}/datasets?limit=3`),
    enabled: open,
  });

  const { data: models } = useQuery({
    queryKey: ["recent-models", slug],
    queryFn: () =>
      apiClient.get<{ data: any[] }>(`/workspaces/${slug}/models?limit=3`),
    enabled: open,
  });

  const items: RecentItem[] = [
    ...(datasets?.data ?? []).map((d: any) => ({
      id: d.id,
      label: d.name,
      type: "dataset" as const,
      timestamp: d.created_at,
      status: d.status,
    })),
    ...(models?.data ?? []).map((m: any) => ({
      id: m.id,
      label: m.name,
      type: "model" as const,
      timestamp: m.created_at,
      status: m.status,
    })),
  ]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    if (open) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open, onClose]);

  if (!open) return null;

  const handleNavigate = (item: RecentItem) => {
    onClose();
    if (item.type === "dataset") router.push(`/w/${slug}/studio/data/${item.id}`);
    else if (item.type === "model") router.push(`/w/${slug}/studio/models/${item.id}`);
  };

  const iconMap = {
    dataset: Database,
    model: BarChart3,
    prediction: MessageSquare,
  };

  const colorMap = {
    dataset: "text-blue-500 bg-blue-500/10",
    model: "text-violet-500 bg-violet-500/10",
    prediction: "text-emerald-500 bg-emerald-500/10",
  };

  return (
    <div
      ref={ref}
      className="absolute bottom-14 right-0 w-72 rounded-xl border border-border/30 bg-card shadow-xl overflow-hidden animate-fade-in-up origin-bottom-right"
    >
      <div className="px-3 py-2 border-b border-border/20">
        <p className="text-[11px] font-semibold text-foreground">Recent Activity</p>
      </div>

      <div className="max-h-64 overflow-y-auto">
        {items.length === 0 ? (
          <div className="py-6 text-center">
            <Clock className="h-5 w-5 mx-auto text-muted-foreground/20 mb-1" />
            <p className="text-[10px] text-muted-foreground/50">No recent activity</p>
          </div>
        ) : (
          items.map((item) => {
            const Icon = iconMap[item.type];
            const color = colorMap[item.type];
            return (
              <button
                key={`${item.type}-${item.id}`}
                onClick={() => handleNavigate(item)}
                className="flex items-center gap-2.5 w-full text-left px-3 py-2 hover:bg-muted/30 transition-colors group"
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${color}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-medium text-foreground truncate">{item.label}</p>
                  <p className="text-[9px] text-muted-foreground/50">
                    {item.type} &middot; {new Date(item.timestamp).toLocaleDateString()}
                  </p>
                </div>
                <ChevronRight className="h-3 w-3 text-muted-foreground/20 group-hover:text-muted-foreground/50 transition-colors shrink-0" />
              </button>
            );
          })
        )}
      </div>

      <button
        onClick={() => { onClose(); router.push(`/w/${slug}/studio/predictions`); }}
        className="w-full px-3 py-2 text-[10px] text-muted-foreground/50 hover:text-foreground hover:bg-muted/20 border-t border-border/20 transition-colors text-center"
      >
        View all activity
      </button>
    </div>
  );
}
