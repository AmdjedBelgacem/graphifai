"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiClient } from "@/lib/api-client";
import { Database, GitCompare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Group, EmptyState, Notice, Properties } from "@/components/workbench";
import type { DatasetVersion, VersionDiff } from "@/types";

interface DatasetVersionsProps {
  slug: string;
  datasetId: string;
}

export function DatasetVersions({ slug, datasetId }: DatasetVersionsProps) {
  const [diffMode, setDiffMode] = useState<string[]>([]);

  const { data: versions } = useQuery({
    queryKey: ["dataset-versions", datasetId],
    queryFn: () =>
      apiClient.get<DatasetVersion[]>(
        `/workspaces/${slug}/datasets/${datasetId}/versions`,
      ),
  });

  const { data: diff } = useQuery({
    queryKey: ["version-diff", datasetId, ...diffMode],
    queryFn: () =>
      apiClient.get<VersionDiff>(
        `/workspaces/${slug}/datasets/${datasetId}/versions/${diffMode[0]}/diff/${diffMode[1]}`,
      ),
    enabled: diffMode.length === 2,
  });

  const list = versions ?? [];

  const handleDiff = (v1: string, v2: string) => {
    if (diffMode[0] === v1 && diffMode[1] === v2) {
      setDiffMode([]);
    } else {
      setDiffMode([v1, v2]);
    }
  };

  if (list.length === 0) {
    return (
      <Group>
        <EmptyState icon={Database} title="One version so far" description="A new version is recorded each time this dataset is uploaded again." />
      </Group>
    );
  }

  return (
    <div className="space-y-4">
      <Group rows>
        {list.map((v, i) => {
          const canDiff = i < list.length - 1;
          const isDiffing = diffMode.includes(v.id);
          return (
            <div key={v.id} className={`flex items-center gap-3 px-4 py-2.5 ${isDiffing ? "bg-primary/[0.06]" : ""}`}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fill-strong text-subhead font-semibold tabular-nums">
                {v.versionNumber}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-callout font-medium">
                  Version {v.versionNumber}
                  <span className="ml-2 font-normal text-muted-foreground">
                    {new Date(v.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </span>
                <span className="block truncate text-subhead text-muted-foreground">
                  {v.rowCount?.toLocaleString() ?? "—"} rows · {v.columnCount ?? "—"} columns · {v.hashSha256?.slice(0, 10)}
                  {v.changeSummary ? ` · ${v.changeSummary}` : ""}
                </span>
              </span>
              {canDiff && (
                <Button variant="ghost" size="sm" onClick={() => handleDiff(list[i + 1].id, v.id)}>
                  <GitCompare className="h-3.5 w-3.5" />
                  {isDiffing ? "Hide changes" : "Changes"}
                </Button>
              )}
            </div>
          );
        })}
      </Group>

      {diff && (
        <Group padded className="space-y-3">
          <p className="text-callout font-medium">Version {diff.versionA} → {diff.versionB}</p>
          <Properties
            items={[
              ...(diff.rowCountChanged !== null
                ? [{ label: "Rows", value: <span className={diff.rowCountChanged >= 0 ? "text-success" : "text-destructive"}>{diff.rowCountChanged >= 0 ? "+" : ""}{diff.rowCountChanged.toLocaleString()}</span> }]
                : []),
              ...(diff.columnsAdded.length ? [{ label: "Added", value: diff.columnsAdded.join(", ") }] : []),
              ...(diff.columnsRemoved.length ? [{ label: "Removed", value: diff.columnsRemoved.join(", ") }] : []),
              ...(diff.columnsChanged.length ? [{ label: "Changed", value: diff.columnsChanged.join(", ") }] : []),
            ]}
          />
          {Object.keys(diff.profileChanges).length > 0 && (
            <Notice tone="info" title="Profile changes">
              {Object.entries(diff.profileChanges).map(([k, v]) => (
                <span key={k} className="block">{k}: {JSON.stringify(v.before)} → {JSON.stringify(v.after)}</span>
              ))}
            </Notice>
          )}
        </Group>
      )}
    </div>
  );
}
