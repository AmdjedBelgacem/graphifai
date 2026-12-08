"use client";

import { memo } from "react";
import { ShieldCheck } from "lucide-react";
import { InlineBar, Metric, Properties, Tag } from "@/components/workbench";

interface ModelOutputProps {
  prediction: number;
  confidence?: number | null;
  /** Regression: conformal range expected to contain the true value `level` of the time. */
  interval?: { lower: number; upper: number; level: number } | null;
  label?: string;
  task?: string;
  targetColumn?: string;
}

function humanizeColumnName(col: string | undefined): string {
  if (!col) return "Predicted value";
  return "Predicted " + col
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function formatPrediction(value: number): string {
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return (value / 1_000_000_000).toFixed(1) + "B";
  if (abs >= 1_000_000) return (value / 1_000_000).toFixed(1) + "M";
  if (abs >= 1_000) return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (Number.isInteger(value)) return value.toString();
  if (abs >= 1) return value.toFixed(2);
  return value.toFixed(4);
}

/** The What-If prediction, laid out for the inspector: the value, then its range or confidence. */
export const ModelOutput = memo(function ModelOutput({
  prediction,
  confidence,
  interval,
  label,
  task,
  targetColumn,
}: ModelOutputProps) {
  const isClassification = task === "classification";
  const hasConfidence = confidence !== undefined && confidence !== null;
  const isHighConfidence = hasConfidence && confidence >= 0.8;
  const confPct = hasConfidence ? Math.round(confidence * 100) : null;

  return (
    <div className="space-y-4">
      <Metric
        label={isClassification ? "Predicted class" : humanizeColumnName(targetColumn)}
        value={isClassification ? label || "—" : formatPrediction(prediction)}
        tone="primary"
      />
      {isHighConfidence && (
        <Tag tone="success">
          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          High confidence
        </Tag>
      )}
      {confPct !== null && (
        <div className="space-y-1.5" data-tour="whatif-confidence">
          <div className="flex items-center justify-between text-subhead">
            <span className="text-muted-foreground">Confidence</span>
            <span className="font-semibold tabular-nums text-foreground">{confPct}%</span>
          </div>
          <InlineBar value={confPct / 100} className="h-2" />
        </div>
      )}
      {interval && (
        <div className="space-y-1.5" data-tour="whatif-interval">
          <Properties
            items={[
              {
                label: `${Math.round(interval.level * 100)}% range`,
                value: (
                  <span className="font-semibold tabular-nums">
                    {formatPrediction(interval.lower)} – {formatPrediction(interval.upper)}
                  </span>
                ),
              },
            ]}
          />
          <p className="text-subhead text-muted-foreground">
            Built to contain the true value {Math.round(interval.level * 100)}% of the time; the model page shows the rate
            achieved on held-out rows.
          </p>
        </div>
      )}
    </div>
  );
});
