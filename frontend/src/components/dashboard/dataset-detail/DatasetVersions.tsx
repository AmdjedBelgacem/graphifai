"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiClient } from "@/lib/api-client";
import { Database, GitCompare, Download, Hash, Rows3, Columns3 } from "lucide-react";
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
      <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
        <Database className="h-10 w-10 mb-3 opacity-30" />
        <p className="text-sm font-medium">No versions yet</p>
        <p className="text-xs mt-1">Versions are created when you re-upload data</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 mb-4">
        <Database className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm text-muted-foreground">
          {list.length} version{list.length > 1 ? "s" : ""} — newest first
        </span>
      </div>

      {/* Version List */}
      <div className="space-y-2">
        {list.map((v, i) => {
          const canDiff = i < list.length - 1 && diffMode.length === 0;
          const isDiffing = diffMode.includes(v.id);
          return (
            <div
              key={v.id}
              className={`flex items-center gap-4 rounded-lg border p-3 transition-colors ${
                isDiffing ? "border-primary/50 bg-primary/5" : "border-border hover:bg-muted/40"
              }`}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold text-primary">
                v{v.versionNumber}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium">
                    Version {v.versionNumber}
                  </p>
                  <span className="text-[10px] text-muted-foreground">
                    {new Date(v.createdAt).toLocaleDateString("en-US", {
                      month: "short", day: "numeric", year: "numeric",
                      hour: "2-digit", minute: "2-digit",
                    })}
                  </span>
                </div>
                <div className="flex items-center gap-3 mt-0.5 text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1"><Rows3 className="h-3 w-3" />{v.rowCount ?? "—"} rows</span>
                  <span className="flex items-center gap-1"><Columns3 className="h-3 w-3" />{v.columnCount ?? "—"} cols</span>
                  <span className="flex items-center gap-1"><Hash className="h-3 w-3" />{v.hashSha256?.slice(0, 12)}</span>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {canDiff && (
                  <button
                    onClick={() => handleDiff(list[i + 1].id, v.id)}
                    className="flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                  >
                    <GitCompare className="h-3 w-3" />
                    Diff
                  </button>
                )}
                {v.changeSummary && (
                  <span className="text-[10px] italic text-muted-foreground max-w-[160px] truncate">
                    {v.changeSummary}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Diff Results */}
      {diff && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4" />
            <span className="text-sm font-medium">
              Diff v{diff.versionA} → v{diff.versionB}
            </span>
            <button onClick={() => setDiffMode([])} className="ml-auto text-[11px] text-muted-foreground hover:text-foreground">
              Close
            </button>
          </div>
          {diff.rowCountChanged !== null && (
            <div className="flex items-center gap-2 text-sm">
              <Rows3 className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Rows: <strong className={diff.rowCountChanged >= 0 ? "text-emerald-500" : "text-red-500"}>{(diff.rowCountChanged >= 0 ? "+" : "")}{diff.rowCountChanged}</strong></span>
            </div>
          )}
          {diff.columnsAdded.length > 0 && (
            <div className="text-sm"><span className="text-emerald-500">+ Added:</span> {diff.columnsAdded.join(", ")}</div>
          )}
          {diff.columnsRemoved.length > 0 && (
            <div className="text-sm"><span className="text-red-500">- Removed:</span> {diff.columnsRemoved.join(", ")}</div>
          )}
          {diff.columnsChanged.length > 0 && (
            <div className="text-sm"><span className="text-amber-500">~ Changed:</span> {diff.columnsChanged.join(", ")}</div>
          )}
          {Object.keys(diff.profileChanges).length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Profile Changes:</p>
              {Object.entries(diff.profileChanges).map(([k, v]) => (
                <div key={k} className="text-xs text-muted-foreground">
                  {k}: {JSON.stringify(v.before)} → {JSON.stringify(v.after)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
