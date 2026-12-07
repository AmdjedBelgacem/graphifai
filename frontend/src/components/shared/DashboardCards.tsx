"use client";

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Card, CardContent } from "@/components/ui/card";
import { Database, FlaskConical, BarChart3, Users } from "lucide-react";

interface DashboardCardsProps {
  workspaceSlug: string;
}

export function DashboardCards({ workspaceSlug }: DashboardCardsProps) {
  const { data: stats } = useQuery({
    queryKey: ["workspace-stats", workspaceSlug],
    queryFn: () =>
      apiClient.get<{
        datasetCount: number;
        modelCount: number;
        memberCount: number;
        predictionCount: number;
      }>(`/workspaces/${workspaceSlug}`),
  });

  const cards = [
    {
      label: "Datasets",
      value: stats?.datasetCount ?? 0,
      icon: Database,
    },
    {
      label: "Models",
      value: stats?.modelCount ?? 0,
      icon: FlaskConical,
    },
    {
      label: "Predictions",
      value: stats?.predictionCount ?? 0,
      icon: BarChart3,
    },
    {
      label: "Members",
      value: stats?.memberCount ?? 0,
      icon: Users,
    },
  ];

  return (
    <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <Card key={card.label}>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  {card.label}
                </p>
                <p className="mt-1 text-3xl font-semibold tracking-tight text-foreground">
                  {card.value}
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center">
                <card.icon className="h-5 w-5 text-muted-foreground" />
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
