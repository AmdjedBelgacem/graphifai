"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

/* Shape written by backend/app/services/tuning.py */
export interface TuningSummary {
  metric?: string;
  folds?: number;
  trials?: number;
  requested_trials?: number;
  seconds?: number;
  default_cv_score?: number;
  best_cv_score?: number;
  improved?: boolean;
  best_params?: Record<string, unknown>;
  fixed?: string[];
  history?: Array<{ trial: number; score: number; best: number }>;
  note?: string;
  skipped?: string;
}

const SERIES = "var(--viz-series-1)";
const REFERENCE = "var(--viz-reference)";
const AXIS = { fontSize: 10, fill: "hsl(var(--muted-foreground))" };

function fmt(v: unknown): string {
  if (v === null || v === undefined) return "none";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : Number(v.toPrecision(4)).toString();
  return String(v);
}

export function TuningCard({ tuning }: { tuning?: TuningSummary | null }) {
  if (!tuning) return null;
  if (tuning.skipped) {
    return (
      <Card className="border border-border/60">
        <CardContent className="p-5 text-sm text-muted-foreground">Hyperparameter tuning skipped: {tuning.skipped}.</CardContent>
      </Card>
    );
  }
  const history = tuning.history ?? [];
  const params = Object.entries(tuning.best_params ?? {});
  return (
    <Card className="border border-border/60">
      <CardContent className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Hyperparameter tuning</h3>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed max-w-2xl">
              {tuning.trials} of {tuning.requested_trials} tries in {tuning.seconds}s, each scored by {tuning.folds}-fold
              cross-validation ({tuning.metric}) on the training rows. {tuning.note}
            </p>
          </div>
          <Badge variant="outline" className="text-[11px]">
            {tuning.improved ? "Tuned settings used" : "Defaults kept"}
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
          <div className="rounded-lg border p-3">
            <p className="text-[11px] text-muted-foreground">Defaults (CV)</p>
            <p className="text-lg font-semibold tabular-nums">{fmt(tuning.default_cv_score)}</p>
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-[11px] text-muted-foreground">Best try (CV)</p>
            <p className="text-lg font-semibold tabular-nums">{fmt(tuning.best_cv_score)}</p>
          </div>
        </div>

        {history.length > 1 && (
          <div>
            <p className="text-xs text-muted-foreground mb-1">Each try (dots) and the best {tuning.metric} so far (line); dashed: the defaults</p>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.5} vertical={false} />
                  <XAxis dataKey="trial" tick={AXIS} tickLine={false} axisLine={false} />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} width={48} domain={["auto", "auto"]}
                    tickFormatter={(v: number) => fmt(v)} />
                  <Tooltip
                    contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                    formatter={(v: number, name: string) => [fmt(v), name === "best" ? "best so far" : "this try"]}
                    labelFormatter={(l) => `Try ${l}`}
                  />
                  {tuning.default_cv_score !== undefined && (
                    <ReferenceLine y={tuning.default_cv_score} stroke={REFERENCE} strokeDasharray="4 4" />
                  )}
                  <Line type="linear" dataKey="score" stroke="none" dot={{ r: 2.5, fill: SERIES, fillOpacity: 0.45, strokeWidth: 0 }}
                    activeDot={{ r: 4 }} isAnimationActive={false} />
                  <Line type="stepAfter" dataKey="best" stroke={SERIES} strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {params.length > 0 && (
          <div>
            <p className="text-xs font-medium mb-1.5">Settings used</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-1">
              {params.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2 text-xs">
                  <span className="text-muted-foreground font-mono">{k}</span>
                  <span className="tabular-nums font-medium">{fmt(v)}</span>
                </div>
              ))}
            </div>
            {!!tuning.fixed?.length && (
              <p className="text-[11px] text-muted-foreground mt-2">Kept as you set them: {tuning.fixed.join(", ")}.</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
