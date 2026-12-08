"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Plus, LineChart } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { Skeleton } from "@/components/ui/skeleton";
import { SplitView, ListPane, ListRow, RowDot, statusTone, EmptyState } from "@/components/workbench";

interface BatchRow {
  id: string;
  name?: string | null;
  status: string;
  row_count?: number | null;
  created_at: string;
}

export default function PredictionsLayout({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const { canUploadData } = usePermissions();
  const [query, setQuery] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["predictions", slug],
    queryFn: () => apiClient.get<{ data: BatchRow[] }>(`/workspaces/${slug}/predictions/batches`),
    refetchInterval: (q) =>
      (q.state.data as { data?: BatchRow[] } | undefined)?.data?.some((b) => b.status === "running" || b.status === "pending") ? 3000 : false,
  });

  const all = useMemo(() => data?.data ?? [], [data]);
  const rows = useMemo(
    () => (query ? all.filter((b) => (b.name || "").toLowerCase().includes(query.toLowerCase())) : all),
    [all, query]
  );
  const base = `/w/${slug}/studio/predictions`;

  const list = (
    <ListPane
      title="Predictions"
      count={all.length || undefined}
      search={all.length > 0 ? { value: query, onChange: setQuery, placeholder: "Search batches" } : undefined}
      actions={
        canUploadData && (
          <Link
            href={`${base}/new`}
            className="flex h-8 w-8 items-center justify-center rounded-full text-primary transition-colors hover:bg-primary/10 lg:h-7 lg:w-7"
            aria-label="New batch prediction"
            title="New batch prediction"
            data-tour="batch-new"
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
        <EmptyState icon={LineChart} title="No predictions yet" description="Score a file with a trained model and download the results." />
      ) : (
        <div className="space-y-px">
          {rows.map((b) => (
            <ListRow
              key={b.id}
              href={`${base}/${b.id}`}
              leading={<LineChart className="h-4 w-4" />}
              title={b.name || "Batch prediction"}
              subtitle={
                <span className="flex items-center gap-1.5">
                  <RowDot tone={statusTone(b.status)} />
                  {b.status === "completed"
                    ? `${(b.row_count ?? 0).toLocaleString()} rows · ${formatDate(b.created_at)}`
                    : b.status === "failed"
                      ? "Failed"
                      : "Scoring…"}
                </span>
              }
            />
          ))}
          {rows.length === 0 && <p className="px-3 py-8 text-center text-callout text-muted-foreground">No batches match.</p>}
        </div>
      )}
    </ListPane>
  );

  return <SplitView list={list}>{children}</SplitView>;
}
