"use client";

import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/workbench";
import { AlertCircle, RefreshCw } from "lucide-react";

export default function DashboardErrorWrapper({
  children,
  error,
  reset,
}: {
  children: React.ReactNode;
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorBoundary>
      <DashboardErrorContent error={error} reset={reset} />
    </ErrorBoundary>
  );
}

/* Renders inside the workbench shell's <main>, so it fills it like a main pane. */
function DashboardErrorContent({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 items-center justify-center bg-card">
      <EmptyState
        icon={AlertCircle}
        title="Something went wrong"
        description={error?.message || "An unexpected error occurred."}
        action={
          <Button variant="secondary" onClick={reset}>
            <RefreshCw className="h-4 w-4" />
            Try again
          </Button>
        }
      />
    </div>
  );
}
