"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface ConfigItem {
  label: string;
  value: string;
  isStatus?: boolean;
}

interface ModelConfigCardProps {
  algorithm?: string;
  task?: string;
  targetColumn?: string;
  framework?: string;
  featureCount?: number;
  hyperparameters?: Record<string, any>;
  createdAt?: string;
  isDeployed?: boolean;
  bestModelName?: string;
  ensembleModels?: string[];
  automlDetails?: Record<string, any>;
  className?: string;
}

export function ModelConfigCard({
  algorithm,
  task,
  targetColumn,
  framework,
  featureCount,
  hyperparameters,
  createdAt,
  isDeployed,
  bestModelName,
  ensembleModels,
  automlDetails,
  className,
}: ModelConfigCardProps) {
  const isAutoML = algorithm === "auto" || algorithm === "autogluon" || !!automlDetails;
  // Columns training left out (identifiers, constants, empty columns), with the reason.
  const dropped = Object.entries(
    (hyperparameters?.column_roles?.dropped ?? {}) as Record<string, string>
  );

  const roles = (hyperparameters?.column_roles ?? {}) as { text?: string[]; high_cardinality?: string[] };
  const balance = hyperparameters?.class_balance as string | null | undefined;
  const tuning = hyperparameters?.tuning as
    | { trials?: number; metric?: string; default_cv_score?: number; best_cv_score?: number; improved?: boolean; skipped?: string }
    | undefined;
  const tuningText = !tuning
    ? null
    : tuning.skipped
      ? `skipped: ${tuning.skipped}`
      : `${tuning.trials} tries, CV ${tuning.metric} ${tuning.default_cv_score?.toFixed(3)} → ${tuning.best_cv_score?.toFixed(3)}${tuning.improved ? "" : " (defaults kept)"}`;

  const forecast = hyperparameters?.forecast as
    | { horizon?: number; date_column?: string; learns?: string }
    | undefined;

  const items: ConfigItem[] = [
    algorithm && {
      label: "Architecture",
      value: isAutoML ? "AutoML" : algorithm.replace(/_/g, " "),
    },
    bestModelName && {
      label: "Best Model",
      value: bestModelName.replace(/_/g, " "),
    },
    framework && framework !== "auto" && framework !== "automl" && {
      label: "Framework",
      value: framework,
    },
    automlDetails?.engine && {
      label: "AutoML Engine",
      value: automlDetails.engine,
    },
    ensembleModels && ensembleModels.length > 0 && {
      label: "Models Compared",
      value: `${ensembleModels.length} candidates`,
    },
    createdAt && { label: "Training Date", value: createdAt },
    featureCount !== undefined && {
      label: "Features",
      value: `${featureCount} columns`,
    },
    forecast?.horizon && {
      label: "Forecast",
      value: `${forecast.horizon} step${forecast.horizon === 1 ? "" : "s"} ahead by ${forecast.date_column}${forecast.learns ? `, learns ${forecast.learns}` : ""}`,
    },
    !!roles.text?.length && {
      label: "Text (word features)",
      value: roles.text.join(", "),
    },
    !!roles.high_cardinality?.length && {
      label: "Target-encoded",
      value: roles.high_cardinality.join(", "),
    },
    balance && {
      label: "Class Balance",
      value: balance === "class_weight" ? "balanced class weights" : "balanced sample weights",
    },
    tuningText && {
      label: "Tuning",
      value: tuningText,
    },
    dropped.length > 0 && {
      label: "Left Out",
      value: dropped.map(([col, reason]) => `${col} (${reason})`).join(", "),
    },
    {
      label: "Status",
      value: isDeployed ? "Production Ready" : "Completed",
      isStatus: true,
    },
  ].filter(Boolean) as ConfigItem[];

  return (
    <Card className={cn("border border-border/60", className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">Model Config</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-between"
          >
            <span className="text-xs text-muted-foreground">{item.label}</span>
            {item.isStatus ? (
              <span className="flex items-center gap-1.5 text-xs font-medium">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {item.value}
              </span>
            ) : (
              <span className="text-xs font-medium capitalize">{item.value}</span>
            )}
          </div>
        ))}
        {isAutoML && (
          <div className="mt-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 text-[11px] text-muted-foreground">
            <span className="font-semibold text-amber-600 dark:text-amber-400">AutoML</span>
            {" \u2014 "}Algorithm was automatically selected via {automlDetails?.engine || "AutoML"}. {
              ensembleModels && ensembleModels.length > 0
                ? `Ensemble of ${ensembleModels.length} models.`
                : "Single best model selected."
            }
          </div>
        )}
      </CardContent>
    </Card>
  );
}
