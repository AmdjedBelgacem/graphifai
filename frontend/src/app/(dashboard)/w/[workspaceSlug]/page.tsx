"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { Card, CardContent } from "@/components/ui/card";
import {
  FlaskConical,
  ArrowUpRight,
  Users,
  Settings,
} from "lucide-react";

export default function WorkspaceHub() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const { currentWorkspace } = useWorkspaceStore();

  return (
    <div className="min-h-full flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-3xl space-y-8">
        {/* Header */}
        <div className="text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            {currentWorkspace?.name || "Workspace"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground max-w-md mx-auto">
            {currentWorkspace?.description || "Your data science workspace"}
          </p>
        </div>

        {/* Module Card */}
        <div className="grid grid-cols-1 gap-6 max-w-md mx-auto w-full">
          <Link href={`/w/${slug}/studio`} className="group block">
            <Card className="border-border/30 hover:border-primary/40 hover:shadow-lg transition-all duration-200 h-full">
              <CardContent className="p-8 flex flex-col items-center text-center gap-5">
                <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center group-hover:bg-primary/15 transition-colors">
                  <FlaskConical className="h-8 w-8 text-primary" />
                </div>
                <div>
                  <h2 className="text-xl font-semibold text-foreground group-hover:text-primary transition-colors">
                    Data Science Studio
                  </h2>
                  <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                    Build, train, and deploy ML models. Manage datasets, run predictions, and analyze results with SHAP explanations.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-sm font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity">
                  <span>Enter Studio</span>
                  <ArrowUpRight className="h-4 w-4" />
                </div>
              </CardContent>
            </Card>
          </Link>

        </div>

        {/* Secondary links */}
        <div className="flex items-center justify-center gap-6 pt-4">
          <Link
            href={`/w/${slug}/members`}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <Users className="h-4 w-4" />
            Team
          </Link>
          <Link
            href={`/w/${slug}/settings`}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <Settings className="h-4 w-4" />
            Settings
          </Link>
        </div>
      </div>
    </div>
  );
}
