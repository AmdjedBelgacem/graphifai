"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/workbench";

export default function ModelsIndex() {
  const slug = useParams().workspaceSlug as string;
  return (
    <div className="flex h-full flex-1 items-center justify-center bg-card">
      <EmptyState
        tour="models-index"
        icon={FlaskConical}
        title="Select a model"
        description="Each model is one reproducible pipeline, scored on rows it never saw."
        action={
          <Button size="sm" asChild>
            <Link href={`/w/${slug}/studio/models/train`} data-tour="models-index-train">Train a model</Link>
          </Button>
        }
      />
    </div>
  );
}
