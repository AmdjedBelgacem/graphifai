"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/workbench";
import { usePermissions } from "@/hooks/usePermissions";

/** Nothing selected (desktop): the main pane asks for a choice. Phones show the list instead. */
export default function DataIndexPage() {
  const slug = useParams().workspaceSlug as string;
  const { canUploadData } = usePermissions();
  return (
    <div className="flex h-full flex-1 items-center justify-center bg-card">
      <EmptyState
        icon={Database}
        title="Select a dataset"
        description="Every upload is profiled column by column: types, gaps, outliers and how columns relate."
        action={
          canUploadData && (
            <Button asChild size="sm" variant="secondary">
              <Link href={`/w/${slug}/studio/data/upload`}>Upload data</Link>
            </Button>
          )
        }
      />
    </div>
  );
}
