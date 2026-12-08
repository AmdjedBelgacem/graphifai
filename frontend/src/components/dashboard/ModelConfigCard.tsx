"use client";

import { Sparkles } from "lucide-react";
import { Properties } from "@/components/workbench";

interface ModelConfigProps {
  algorithm?: string;
  framework?: string;
  featureCount?: number;
  hyperparameters?: Record<string, any>;
  bestModelName?: string;
  ensembleModels?: string[];
  automlDetails?: Record<string, any>;
}

/**
 * How the model was trained, as inspector properties: the AutoML winner, features,
 * forecast set-up, encoded columns, class balance, tuning and the columns left out.
 * (Algorithm, task, target and live status sit in the inspector's Model block.)
 */
export function ModelConfig({
  algorithm,
  framework,
  featureCount,
  hyperparameters,
  bestModelName,
  ensembleModels,
  automlDetails,
}: ModelConfigProps) {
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

  const items = [
    bestModelName && { label: "Best model", value: <span className="capitalize">{bestModelName.replace(/_/g, " ")}</span> },
    framework && framework !== "auto" && framework !== "automl" && { label: "Framework", value: framework },
    automlDetails?.engine && { label: "AutoML engine", value: <span className="capitalize">{automlDetails.engine}</span> },
    ensembleModels && ensembleModels.length > 0 && { label: "Compared", value: `${ensembleModels.length} candidates` },
    featureCount !== undefined && { label: "Features", value: `${featureCount} columns` },
    forecast?.horizon && {
      label: "Forecast",
      value: `${forecast.horizon} step${forecast.horizon === 1 ? "" : "s"} ahead by ${forecast.date_column}${forecast.learns ? `, learns ${forecast.learns}` : ""}`,
    },
    !!roles.text?.length && { label: "Text (words)", value: roles.text.join(", ") },
    !!roles.high_cardinality?.length && { label: "Target-encoded", value: roles.high_cardinality.join(", ") },
    balance && {
      label: "Class balance",
      value: balance === "class_weight" ? "balanced class weights" : "balanced sample weights",
    },
    tuningText && { label: "Tuning", value: tuningText },
    dropped.length > 0 && { label: "Left out", value: dropped.map(([col, reason]) => `${col} (${reason})`).join(", ") },
  ].filter(Boolean) as { label: string; value: React.ReactNode }[];

  return (
    <div className="space-y-3">
      {items.length > 0 ? <Properties items={items} /> : <p className="text-subhead text-muted-foreground">Default settings.</p>}
      {isAutoML && (
        <p className="flex gap-2 text-subhead text-muted-foreground">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
          <span>
            Algorithm chosen automatically by {automlDetails?.engine || "AutoML"}.{" "}
            {ensembleModels && ensembleModels.length > 0
              ? `Ensemble of ${ensembleModels.length} models.`
              : "Single best model selected."}
          </span>
        </p>
      )}
    </div>
  );
}
