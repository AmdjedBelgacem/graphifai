"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Plus, Database, GitBranch } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { usePermissions } from "@/hooks/usePermissions";
import { Skeleton } from "@/components/ui/skeleton";
import { SplitView, ListPane, ListRow, RowDot, statusTone, EmptyState } from "@/components/workbench";

interface DatasetRow {
  id: string;
  name: string;
  status: string;
  original_filename: string;
  file_size_bytes: number;
  row_count?: number | null;
  column_count?: number | null;
  created_at: string;
  parent_dataset_id?: string | null;
}

function compact(n?: number | null) {
  if (!n) return "";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

export default function DataLayout({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const { canUploadData } = usePermissions();
  const [query, setQuery] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["datasets", slug],
    queryFn: () => apiClient.get<{ data: DatasetRow[]; meta: unknown }>(`/workspaces/${slug}/datasets?limit=500`),
    refetchInterval: (q) => {
      const rows = (q.state.data as { data?: DatasetRow[] } | undefined)?.data;
      return rows?.some((d) => ["running", "pending", "processing"].includes(d.status)) ? 3000 : false;
    },
  });

  const all = useMemo(() => data?.data ?? [], [data]);
  const rows = useMemo(
    () => (query ? all.filter((d) => `${d.name} ${d.original_filename}`.toLowerCase().includes(query.toLowerCase())) : all),
    [all, query]
  );
  const base = `/w/${slug}/studio/data`;

  const list = (
    <ListPane
      title="Data"
      count={all.length || undefined}
      search={all.length > 0 ? { value: query, onChange: setQuery, placeholder: "Search datasets" } : undefined}
      actions={
        canUploadData && (
          <Link
            href={`${base}/upload`}
            className="flex h-8 w-8 items-center justify-center rounded-full text-primary transition-colors hover:bg-primary/10 lg:h-7 lg:w-7"
            aria-label="Upload data"
            title="Upload data"
            data-tour="data-add"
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
        <EmptyState icon={Database} title="No data yet" description="Upload a CSV, Excel, Parquet or JSON file, or a zip of image folders." />
      ) : (
        <div className="space-y-px">
          {rows.map((d) => (
            <ListRow
              key={d.id}
              href={`${base}/${d.id}`}
              leading={d.parent_dataset_id ? <GitBranch className="h-4 w-4" /> : <Database className="h-4 w-4" />}
              title={d.name}
              subtitle={
                <span className="flex items-center gap-1.5">
                  <RowDot tone={statusTone(d.status)} />
                  {d.status === "completed"
                    ? `${compact(d.row_count)} rows · ${d.column_count ?? "—"} columns`
                    : d.status === "failed"
                      ? "Analysis failed"
                      : "Analysing…"}
                </span>
              }
            />
          ))}
          {rows.length === 0 && <p className="px-3 py-8 text-center text-callout text-muted-foreground">No datasets match “{query}”.</p>}
        </div>
      )}
    </ListPane>
  );

  return <SplitView list={list}>{children}</SplitView>;
}
