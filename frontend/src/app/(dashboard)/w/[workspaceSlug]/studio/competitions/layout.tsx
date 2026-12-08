"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Plus, Trophy } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { Skeleton } from "@/components/ui/skeleton";
import { SplitView, ListPane, ListRow, RowDot, EmptyState } from "@/components/workbench";
import { type Competition, fmtScore } from "@/components/dashboard/competition/shared";

function rowTone(c: Competition): "success" | "warning" | "destructive" | "info" | "muted" {
  if (c.status === "completed") return c.submission_valid === false ? "warning" : "success";
  if (c.status === "failed") return "destructive";
  if (c.status === "queued" || c.status === "running") return "info";
  return "muted";
}

function rowText(c: Competition): string {
  if (c.status === "completed") return `${c.metric_label ?? c.metric} ${fmtScore(c.estimate)}`;
  if (c.status === "running") return `Running · ${c.progress}%`;
  if (c.status === "queued") return "Queued";
  if (c.status === "failed") return "Failed";
  return `Check the setup · ${formatDate(c.created_at ?? "")}`;
}

export default function CompetitionsLayout({ children }: { children: React.ReactNode }) {
  const slug = useParams().workspaceSlug as string;
  const { canTrain } = usePermissions();
  const [query, setQuery] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["competitions", slug],
    queryFn: () => apiClient.get<{ data: Competition[] }>(`/workspaces/${slug}/competitions`),
    refetchInterval: (q) =>
      (q.state.data as { data?: Competition[] } | undefined)?.data?.some((c) => c.status === "running" || c.status === "queued")
        ? 3000
        : false,
  });

  const all = useMemo(() => data?.data ?? [], [data]);
  const rows = useMemo(
    () => (query ? all.filter((c) => c.name.toLowerCase().includes(query.toLowerCase())) : all),
    [all, query]
  );
  const base = `/w/${slug}/studio/competitions`;

  const list = (
    <ListPane
      title="Competitions"
      count={all.length || undefined}
      search={all.length > 0 ? { value: query, onChange: setQuery, placeholder: "Search competitions" } : undefined}
      actions={
        canTrain && (
          <Link
            href={`${base}/new`}
            data-tour="competitions-new"
            className="flex h-8 w-8 items-center justify-center rounded-full text-primary transition-colors hover:bg-primary/10 lg:h-7 lg:w-7"
            aria-label="New competition"
            title="New competition"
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
        <EmptyState
          icon={Trophy}
          title="No competitions yet"
          description="Paste a competition brief, add its files and get a checked submission."
        />
      ) : (
        <div className="space-y-px">
          {rows.map((c) => (
            <ListRow
              key={c.id}
              href={`${base}/${c.id}`}
              leading={<Trophy className="h-4 w-4" />}
              title={c.name}
              subtitle={
                <span className="flex items-center gap-1.5 tabular-nums">
                  <RowDot tone={rowTone(c)} />
                  {rowText(c)}
                </span>
              }
            />
          ))}
          {rows.length === 0 && <p className="px-3 py-8 text-center text-callout text-muted-foreground">No competitions match.</p>}
        </div>
      )}
    </ListPane>
  );

  return <SplitView list={list}>{children}</SplitView>;
}
