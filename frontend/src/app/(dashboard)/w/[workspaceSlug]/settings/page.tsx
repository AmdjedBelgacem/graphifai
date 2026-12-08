"use client";

import { Settings } from "lucide-react";
import { EmptyState } from "@/components/workbench";

/** Nothing selected (desktop): the main pane asks for a choice. Phones show the list instead. */
export default function SettingsIndexPage() {
  return (
    <div className="flex h-full flex-1 items-center justify-center bg-card">
      <EmptyState icon={Settings} title="Select a section" description="Workspace settings, your profile and account, security and AI providers." />
    </div>
  );
}
