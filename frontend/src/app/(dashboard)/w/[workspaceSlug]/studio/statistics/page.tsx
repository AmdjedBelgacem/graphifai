"use client";

import { Sigma } from "lucide-react";
import { EmptyState } from "@/components/workbench";

/** Nothing selected (desktop): the main pane asks for a choice. Phones show the list instead. */
export default function StatisticsIndexPage() {
  return (
    <div className="flex h-full flex-1 items-center justify-center bg-card">
      <EmptyState
        icon={Sigma}
        title="Select a test"
        description="Hypothesis tests, A/B tests, sample sizes and model comparisons, with effect sizes and confidence intervals."
      />
    </div>
  );
}
