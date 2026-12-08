"use client";

import { memo } from "react";

interface SHAPContribution {
  feature: string;
  value: number;
}

/**
 * Contributions as bars narrow enough for the inspector.
 * `signed` (per-prediction SHAP): diverging bars around a centre line, same colours as
 * FeatureImportanceChart (raises = --viz-div-neg, lowers = --viz-div-pos).
 * Unsigned (the model's mean |SHAP|): one-colour bars from the left, no direction.
 */
export const SHAPContributions = memo(function SHAPContributions({
  contributions,
  limit = 12,
  signed = true,
}: {
  contributions: SHAPContribution[];
  limit?: number;
  signed?: boolean;
}) {
  const sorted = [...contributions]
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    .slice(0, limit);
  const maxAbs = Math.max(...sorted.map((c) => Math.abs(c.value)), 0.01);

  return (
    <div className="space-y-3">
      {signed && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-subhead text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-sm"
              style={{ background: "var(--viz-div-neg)" }}
              aria-hidden="true"
            />
            Raises it
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-sm"
              style={{ background: "var(--viz-div-pos)" }}
              aria-hidden="true"
            />
            Lowers it
          </span>
        </div>
      )}
      <ul className="space-y-2.5" aria-label="Feature contributions">
        {sorted.map((c) => {
          const isPositive = c.value >= 0;
          const half = (Math.abs(c.value) / maxAbs) * 50;
          return (
            <li key={c.feature} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-subhead">
                <span className="min-w-0 truncate text-foreground">{c.feature}</span>
                <span className="shrink-0 font-semibold tabular-nums text-foreground">
                  {signed && (isPositive ? "+" : "−")}
                  {Math.abs(c.value).toFixed(3)}
                </span>
              </div>
              <div className="relative h-1.5 rounded-full bg-fill">
                {signed ? (
                  <>
                    <span
                      className="absolute inset-y-[-2px] left-1/2 w-px bg-separator"
                      aria-hidden="true"
                    />
                    <span
                      className="absolute inset-y-0 rounded-full transition-all duration-500"
                      style={{
                        width: `${half}%`,
                        left: isPositive ? "50%" : `${50 - half}%`,
                        background: isPositive ? "var(--viz-div-neg)" : "var(--viz-div-pos)",
                      }}
                      aria-hidden="true"
                    />
                  </>
                ) : (
                  <span
                    className="absolute inset-y-0 left-0 rounded-full transition-all duration-500"
                    style={{ width: `${half * 2}%`, background: "var(--viz-series-1)" }}
                    aria-hidden="true"
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {contributions.length > sorted.length && (
        <p className="text-subhead text-muted-foreground">
          {contributions.length - sorted.length} smaller contributions not shown.
        </p>
      )}
    </div>
  );
});
