"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import { EmptyState } from "@/components/workbench";

export default function CompetitionsIndex() {
  const slug = useParams().workspaceSlug as string;
  const { canTrain } = usePermissions();
  return (
    <div className="flex h-full flex-1 items-center justify-center bg-card">
      <EmptyState
        icon={Trophy}
        title="Select a competition"
        description="Competition mode reads a brief like Kaggle's, picks the validation and models, and writes a checked submission with its notebook and deck."
        action={
          canTrain && (
            <Button size="sm" asChild>
              <Link href={`/w/${slug}/studio/competitions/new`}>New competition</Link>
            </Button>
          )
        }
      />
    </div>
  );
}
