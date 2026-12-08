"use client";

import { useRouter } from "next/navigation";
import { GitBranch, Radio } from "lucide-react";
import { formatDate } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusLabel, primaryMetric } from "@/components/dashboard/StatusLabel";
import { Group, EmptyState, Table, Th, Td, Tag } from "@/components/workbench";
import { algoName } from "./algorithms";

export interface ModelVersion {
  id: string;
  name: string;
  version: number;
  algorithm: string;
  task?: string;
  status: string;
  is_deployed?: boolean;
  created_at: string;
  metrics?: Record<string, unknown>;
}

/** Every version of a model as one table; a row opens that version. */
export function VersionsList({
  slug,
  modelId,
  versions,
  isLoading,
}: {
  slug: string;
  modelId: string;
  versions?: ModelVersion[];
  isLoading?: boolean;
}) {
  const router = useRouter();
  if (isLoading) return <Skeleton className="h-40 rounded-[12px]" />;
  if (!versions || versions.length === 0) {
    return (
      <Group>
        <EmptyState icon={GitBranch} title="No other versions" description="Retraining with the same name adds a version here." />
      </Group>
    );
  }
  return (
    <Group>
      <Table>
        <thead>
          <tr>
            <Th>Version</Th>
            <Th>Algorithm</Th>
            <Th>Status</Th>
            <Th align="right">Score</Th>
            <Th className="hidden @xl:table-cell">Trained</Th>
          </tr>
        </thead>
        <tbody>
          {versions.map((v) => {
            const pm = primaryMetric(v.task ?? "", v.metrics);
            return (
              <tr
                key={v.id}
                className="cursor-pointer transition-colors hover:bg-fill"
                onClick={() => router.push(`/w/${slug}/studio/models/${v.id}`)}
              >
                <Td>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium tabular-nums">v{v.version}</span>
                    {v.id === modelId && <Tag>Current</Tag>}
                    {v.is_deployed && <Tag tone="success"><Radio className="h-3 w-3" aria-hidden />Deployed</Tag>}
                  </span>
                </Td>
                <Td className="text-muted-foreground">{algoName(v.algorithm)}</Td>
                <Td><StatusLabel status={v.status} /></Td>
                <Td align="right" className="text-muted-foreground">
                  {v.status === "completed" && pm.value != null ? `${pm.label} ${pm.value.toFixed(3)}` : "—"}
                </Td>
                <Td className="hidden whitespace-nowrap text-muted-foreground @xl:table-cell">{formatDate(v.created_at)}</Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </Group>
  );
}
