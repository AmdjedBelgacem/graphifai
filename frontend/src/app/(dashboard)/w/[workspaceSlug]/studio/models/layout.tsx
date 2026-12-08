"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Plus, FlaskConical, Radio } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { usePermissions } from "@/hooks/usePermissions";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/motion";
import { primaryMetric } from "@/components/dashboard/StatusLabel";
import { SplitView, ListPane, ListRow, RowDot, statusTone, EmptyState } from "@/components/workbench";

interface ModelRow {
  id: string;
  name: string;
  status: string;
  algorithm: string;
  task: string;
  target_column: string;
  version: number;
  created_at: string;
  is_deployed?: boolean;
  date_column?: string | null;
  metrics?: Record<string, unknown>;
}

const algoLabel = (a: string) => {
  const t = a.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

type Filter = "all" | "live" | "training" | "failed";

export default function ModelsLayout({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const { canTrain } = usePermissions();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const { data, isLoading } = useQuery({
    queryKey: ["models", slug],
    queryFn: () => apiClient.get<{ data: ModelRow[] }>(`/workspaces/${slug}/models?limit=500`),
    refetchInterval: (q) =>
      (q.state.data as { data?: ModelRow[] } | undefined)?.data?.some((m) => m.status === "running" || m.status === "pending") ? 5000 : false,
  });

  const all = useMemo(() => data?.data ?? [], [data]);
  const rows = useMemo(
    () =>
      all
        .filter((m) =>
          filter === "all"
            ? true
            : filter === "live"
              ? m.is_deployed
              : filter === "training"
                ? m.status === "running" || m.status === "pending"
                : m.status === "failed"
        )
        .filter((m) => !query || `${m.name} ${m.algorithm} ${m.target_column}`.toLowerCase().includes(query.toLowerCase())),
    [all, filter, query]
  );
  const base = `/w/${slug}/studio/models`;

  const list = (
    <ListPane
      title="Models"
      count={all.length || undefined}
      search={all.length > 0 ? { value: query, onChange: setQuery, placeholder: "Search models" } : undefined}
      filter={
        all.length > 0 && (
          <div data-tour="models-filter">
          <SegmentedControl<Filter>
            ariaLabel="Filter models"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "live", label: "Live" },
              { value: "training", label: "Training" },
              { value: "failed", label: "Failed" },
            ]}
            className="w-full"
          />
          </div>
        )
      }
      actions={
        canTrain && (
          <Link
            href={`${base}/train`}
            data-tour="models-train"
            className="flex h-8 w-8 items-center justify-center rounded-full text-primary transition-colors hover:bg-primary/10 lg:h-7 lg:w-7"
            aria-label="Train a model"
            title="Train a model"
          >
            <Plus className="h-[18px] w-[18px]" />
          </Link>
        )
      }
    >
      {isLoading ? (
        <div className="space-y-1 px-1 pt-1">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 rounded-[8px]" />
          ))}
        </div>
      ) : all.length === 0 ? (
        <EmptyState icon={FlaskConical} title="No models yet" description="Pick a dataset and the column to predict; AutoML keeps the best algorithm." />
      ) : (
        <div className="space-y-px">
          {rows.map((m) => {
            const pm = primaryMetric(m.task, m.metrics);
            return (
              <ListRow
                key={m.id}
                href={`${base}/${m.id}`}
                leading={m.is_deployed ? <Radio className="h-4 w-4" aria-label="Live" /> : <FlaskConical className="h-4 w-4" />}
                title={m.name}
                subtitle={
                  <span className="flex items-center gap-1.5">
                    <RowDot tone={statusTone(m.status)} />
                    <span className="truncate">
                      {m.status === "completed"
                        ? `${algoLabel(m.algorithm)} · v${m.version}`
                        : m.status === "failed"
                          ? "Training failed"
                          : "Training…"}
                    </span>
                  </span>
                }
                trailing={m.status === "completed" && pm.value != null ? pm.value.toFixed(3) : undefined}
              />
            );
          })}
          {rows.length === 0 && <p className="px-3 py-8 text-center text-callout text-muted-foreground">No models match.</p>}
        </div>
      )}
    </ListPane>
  );

  return <SplitView list={list}>{children}</SplitView>;
}
