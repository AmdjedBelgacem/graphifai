"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { MainPane, Section } from "@/components/workbench";
import { VersionsList, type ModelVersion } from "@/components/dashboard/model-detail/VersionsList";

export default function ModelVersionsPage() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const modelId = params.modelId as string;

  const { data: versions, isLoading } = useQuery({
    queryKey: ["model-versions", modelId],
    queryFn: () =>
      apiClient.get<ModelVersion[]>(`/workspaces/${slug}/models/${modelId}/versions`),
  });

  const current = versions?.find((v) => v.id === modelId);
  const name = current?.name ?? versions?.[0]?.name;

  return (
    <MainPane
      title="Version history"
      meta={
        <>
          {name && <span>{name}</span>}
          {versions && <span className="tabular-nums">{versions.length} version{versions.length === 1 ? "" : "s"}</span>}
        </>
      }
      back={{ href: `/w/${slug}/studio/models/${modelId}`, label: name ?? "Model" }}
      backAlways
    >
      <Section tour="versions-history" title="Versions" description="Every training run under this name, newest first. Only one version serves predictions at a time.">
        <VersionsList slug={slug} modelId={modelId} versions={versions} isLoading={isLoading} />
      </Section>
    </MainPane>
  );
}
