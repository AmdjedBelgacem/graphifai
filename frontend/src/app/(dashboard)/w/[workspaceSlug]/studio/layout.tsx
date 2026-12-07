"use client";

import { StudioSidebar } from "@/components/shared/StudioSidebar";
import { useParams } from "next/navigation";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";

export default function StudioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams();
  const slug = params.workspaceSlug as string;

  return (
    <div className="flex h-full">
      <StudioSidebar workspaceSlug={slug} />
      <div className="flex-1 min-w-0 md:pl-[248px] overflow-auto">
        <div className="p-6">
          <ErrorBoundary>{children}</ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
