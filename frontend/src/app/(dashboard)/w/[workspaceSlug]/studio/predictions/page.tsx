"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { LineChart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import { EmptyState } from "@/components/workbench";

export default function PredictionsIndex() {
  const slug = useParams().workspaceSlug as string;
  const { canUploadData } = usePermissions();
  return (
    <div className="flex h-full flex-1 items-center justify-center bg-card">
      <EmptyState
        icon={LineChart}
        title="Select a batch"
        description="Batch predictions score a whole file with a deployed model."
        action={
          canUploadData && (
            <Button size="sm" asChild data-tour="batch-new">
              <Link href={`/w/${slug}/studio/predictions/new`}>New batch</Link>
            </Button>
          )
        }
      />
    </div>
  );
}
