"use client";

import * as React from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Group, GroupRow, InlineBar, Metric, MetricStrip, Notice, Section, Table, Tag, Td, Th } from "@/components/workbench";
import { type Candidate, type Report, OUTPUT_LABEL, fmtScore, fmtSeconds, shownScore } from "./shared";

/** Fold scores on one line, with the mean: how much the estimate moves between folds. */
function FoldStrip({ scores, mean, label }: { scores: number[]; mean: number | null; label: string }) {
  if (!scores.length || mean === null) return null;
  const lo = Math.min(...scores, mean);
  const hi = Math.max(...scores, mean);
  const pad = (hi - lo) * 0.15 || Math.abs(mean) * 0.01 || 0.01;
  const x = (v: number) => ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100;
  return (
    <Group padded>
      <p className="text-subhead text-muted-foreground">{label} on each fold</p>
      <div className="relative mt-6 mb-7 h-8" role="img" aria-label={`Fold scores: ${scores.map((s) => s.toFixed(4)).join(", ")}; mean ${mean.toFixed(4)}`}>
        <div className="absolute inset-x-0 top-1/2 h-px bg-separator" />
        <div className="absolute top-0 bottom-0 w-px bg-foreground" style={{ left: `${x(mean)}%` }}>
          <span className="absolute -top-5 -translate-x-1/2 whitespace-nowrap text-[11px] font-medium tabular-nums text-foreground">
            mean {mean.toFixed(4)}
          </span>
        </div>
        {scores.map((s, i) => (
          <span
            key={i}
            title={`Fold ${i + 1}: ${s.toFixed(4)}`}
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-card"
            style={{ left: `${x(s)}%` }}
          />
        ))}
        <span className="absolute -bottom-6 left-0 text-[11px] tabular-nums text-muted-foreground">{(lo - pad).toFixed(4)}</span>
        <span className="absolute -bottom-6 right-0 text-[11px] tabular-nums text-muted-foreground">{(hi + pad).toFixed(4)}</span>
      </div>
    </Group>
  );
}

export function OverviewTab({ report }: { report: Report }) {
  const { estimate, metric, submission, blend, candidates } = report;
  const checks = submission.checks ?? [];
  const passed = checks.filter((c) => c.ok).length;
  const best = candidates.find((c) => c.name === blend.best_single?.name);
  const beats =
    estimate.mean !== null && estimate.baseline?.mean !== null
      ? metric.higher_is_better
        ? estimate.mean > (estimate.baseline.mean ?? 0)
        : estimate.mean < (estimate.baseline.mean ?? 0)
      : null;
  return (
    <div className="space-y-8">
      <MetricStrip tour="competition-metrics">
        <Metric
          label={`Cross-validated ${shortMetric(metric.label)}`}
          value={fmtScore(estimate.mean)}
          detail={estimate.std !== null ? `± ${fmtScore(estimate.std)} across folds` : `${metric.higher_is_better ? "Higher" : "Lower"} is better`}
          tone="primary"
        />
        <Metric label="No-skill baseline" value={fmtScore(estimate.baseline?.mean)} detail={beats === null ? undefined : beats ? "Beaten" : "Not beaten"} />
        <Metric label="Best single model" value={fmtScore(shownScore(best ?? blend.best_single))} detail={best?.label} />
        <Metric
          label="Submission checks"
          value={`${passed} of ${checks.length}`}
          detail={submission.valid ? "Ready to upload" : "Needs attention"}
          tone={submission.valid ? "success" : "destructive"}
        />
      </MetricStrip>
      {beats === false && (
        <Notice tone="warning" title="The model doesn't beat the no-skill baseline">
          The columns may not hold the signal, or the metric or the target may be set wrong. Check the setup.
        </Notice>
      )}
      <Section tour="competition-fold-scores" title="How sure the score is" description={estimate.note}>
        <FoldStrip scores={estimate.fold_scores ?? []} mean={estimate.mean} label={metric.label} />
      </Section>
      <Section title="Next" tour="competition-next">
        <Group rows>
          <GroupRow leading={<Step n={1} />} title="Download submission.csv" subtitle={`${submission.rows.toLocaleString()} rows; columns ${submission.columns.join(", ")}.`} />
          <GroupRow leading={<Step n={2} />} title="Upload it on the competition's Submit page" subtitle="The public leaderboard scores part of the test rows, so its number moves a little from this estimate." />
          <GroupRow leading={<Step n={3} />} title="Open the notebook to go further" subtitle="It repeats this run with the same folds, models and weights, then writes the same file." />
        </Group>
      </Section>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold tabular-nums text-primary">{n}</span>
  );
}

export function ModelsTab({ report }: { report: Report }) {
  const { candidates, blend, metric, estimate } = report;
  const inBlend = new Map(blend.weights.map((w) => [w.name, w.weight]));
  const best = candidates.find((c) => c.name === blend.best_single?.name);
  const post = blend.post_process;
  return (
    <div className="space-y-8">
      <Section
        tour="competition-models"
        title="Every model on the same folds"
        description={`Cross-validated ${metric.label} (${metric.higher_is_better ? "higher" : "lower"} is better). The best two were tuned with a hyperparameter search on the same metric.`}
      >
        <Group>
          <Table>
            <thead>
              <tr>
                <Th>Model</Th>
                <Th align="right">Score</Th>
                <Th align="right">Spread</Th>
                <Th align="right">Time</Th>
                <Th>Tuning</Th>
                <Th align="right">In blend</Th>
              </tr>
            </thead>
            <tbody>
              {ordered(candidates, metric.higher_is_better).map((c) => (
                <tr key={c.name}>
                  <Td>
                    <span className="inline-flex items-center gap-2">
                      {c.label ?? c.name}
                      {c.name === blend.best_single?.name && <Tag tone="primary">Best single</Tag>}
                    </span>
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {c.error ? <span className="text-destructive">Failed</span> : c.skipped ? <span className="text-muted-foreground">Skipped</span> : fmtScore(shownScore(c))}
                  </Td>
                  <Td align="right" className="tabular-nums text-muted-foreground">{c.std != null ? `± ${fmtScore(c.std)}` : "—"}</Td>
                  <Td align="right" className="tabular-nums text-muted-foreground">{fmtSeconds(c.seconds)}</Td>
                  <Td className="text-muted-foreground">
                    {c.tuned ? `${c.tuned.trials} tries${c.tuned.improved ? "" : ", defaults kept"}` : c.name.endsWith("_tuned") ? "Tuned" : "—"}
                  </Td>
                  <Td align="right" className="tabular-nums">{inBlend.has(c.name) ? `${Math.round((inBlend.get(c.name) ?? 0) * 100)}%` : "—"}</Td>
                </tr>
              ))}
              <tr>
                <Td className="text-muted-foreground">No-skill baseline</Td>
                <Td align="right" className="tabular-nums text-muted-foreground">{fmtScore(estimate.baseline?.mean)}</Td>
                <td colSpan={4} />
              </tr>
            </tbody>
          </Table>
        </Group>
      </Section>
      <Section
        tour="competition-blend"
        title="The blend"
        description={`Ensemble selection on out-of-fold predictions: ${fmtScore(estimate.mean)} for the blend vs ${fmtScore(shownScore(best ?? blend.best_single))} for the best single model (mean across folds).`}
      >
        <Group rows>
          {blend.weights.map((w) => (
            <div key={w.name} className="grid grid-cols-[minmax(0,12rem)_1fr_3rem] items-center gap-3 px-4 py-2.5">
              <span className="truncate text-callout text-foreground">{w.label}</span>
              <InlineBar value={w.weight} />
              <span className="text-right text-subhead tabular-nums text-muted-foreground">{Math.round(w.weight * 100)}%</span>
            </div>
          ))}
        </Group>
        <ul className="space-y-1.5 text-callout text-muted-foreground">
          {post?.kind === "threshold" && (
            <li>
              Yes/no cut-off moved from 0.50 to {post.value?.toFixed(2)} on out-of-fold rows ({fmtScore(post.oof_before)} → {fmtScore(post.oof_after)}).
            </li>
          )}
          {post?.kind === "cutpoints" && (
            <li>
              Ratings are cut from the expected class at tuned cut-points ({post.values?.map((v) => v.toFixed(2)).join(", ")}): {fmtScore(post.oof_before)} → {fmtScore(post.oof_after)}.
            </li>
          )}
          {blend.log_target && <li>Models learn log(1 + target), the scale the metric measures; predictions are never negative.</li>}
          {blend.balanced_classes && <li>Classes are weighted equally in training, as the metric weighs them.</li>}
          <li>Every model in the blend is refit on all training rows before predicting the test file.</li>
        </ul>
      </Section>
    </div>
  );
}

export function ValidationTab({ report }: { report: Report }) {
  const { validation, adversarial, columns, data } = report;
  const dropped = Object.entries(columns.dropped ?? {});
  const tone = !adversarial ? "neutral" : adversarial.auc < 0.6 ? "success" : adversarial.auc < 0.9 ? "warning" : "destructive";
  return (
    <div className="space-y-8">
      <Section title="Folds" tour="competition-folds-reason">
        <Notice tone="info" title={`${validation.folds} folds`}>{validation.reason}</Notice>
      </Section>
      {adversarial && (
        <Section tour="competition-adversarial" title="Training vs test rows" description="A model tries to tell them apart. An AUC near 0.5 means they look alike and the estimate should carry over.">
          <MetricStrip className="@2xl:grid-cols-2">
            <Metric label="Train-vs-test AUC" value={adversarial.auc.toFixed(2)} tone={tone === "success" ? "success" : tone === "warning" ? "warning" : tone === "destructive" ? "destructive" : undefined} detail={adversarial.verdict} />
            <Metric label="Rows compared" value={`${adversarial.rows[0].toLocaleString()} + ${adversarial.rows[1].toLocaleString()}`} detail="Training + test (sampled)" />
          </MetricStrip>
          <p className="text-callout text-muted-foreground">{adversarial.detail}</p>
          {adversarial.top_features.length > 0 && (
            <Group rows>
              {adversarial.top_features.map((f) => (
                <div key={f.feature} className="grid grid-cols-[minmax(0,12rem)_1fr_3rem] items-center gap-3 px-4 py-2.5">
                  <span className="truncate text-callout text-foreground">{f.feature}</span>
                  <InlineBar value={f.share} tone="muted" />
                  <span className="text-right text-subhead tabular-nums text-muted-foreground">{Math.round(f.share * 100)}%</span>
                </div>
              ))}
            </Group>
          )}
        </Section>
      )}
      <Section tour="competition-columns" title="Columns" description={`${columns.used.length} used from ${data.train_rows.toLocaleString()} training rows${data.dropped_rows ? `; ${data.dropped_rows.toLocaleString()} rows without a target left out` : ""}.`}>
        <Group rows>
          {Object.entries(columns.roles ?? {})
            .filter(([, cols]) => cols.length)
            .map(([role, cols]) => (
              <GroupRow key={role} title={ROLE_LABEL[role] ?? role} subtitle={cols.join(", ")} trailing={cols.length} />
            ))}
          {dropped.length > 0 && (
            <GroupRow title="Left out" subtitle={dropped.map(([c, r]) => `${c} (${r})`).join(", ")} trailing={dropped.length} />
          )}
        </Group>
      </Section>
    </div>
  );
}

const ROLE_LABEL: Record<string, string> = {
  numeric: "Numbers",
  categorical: "Categories",
  high_cardinality: "Many-valued categories (target-encoded)",
  dates: "Dates (calendar parts)",
  text: "Free text (word features)",
  images: "Images",
};

export function SubmissionTab({ report }: { report: Report }) {
  const { submission, spec } = report;
  const cols = submission.columns;
  return (
    <div className="space-y-8">
      <Section tour="competition-checks" title="Checks" description={`${OUTPUT_LABEL[spec.output ?? "value"]}, matched to the ${spec.files?.sample ? "sample file" : "test file"} by ${spec.id_column}.`}>
        <Group rows>
          {submission.checks.map((c) => (
            <GroupRow
              key={c.check}
              leading={c.ok ? <CheckCircle2 className="h-4 w-4 text-success" aria-hidden /> : <XCircle className="h-4 w-4 text-destructive" aria-hidden />}
              title={c.check}
              subtitle={c.detail}
              trailing={<span className={c.ok ? "text-success" : "text-destructive"}>{c.ok ? "Passed" : "Failed"}</span>}
            />
          ))}
        </Group>
      </Section>
      <Section title="First rows" tour="competition-preview">
        <Group>
          <Table>
            <thead>
              <tr>
                {cols.map((c) => (
                  <Th key={c} align={c === spec.id_column ? "left" : "right"}>{c}</Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {submission.preview.map((row, i) => (
                <tr key={i}>
                  {cols.map((c) => {
                    const v = row[c];
                    return (
                      <Td key={c} align={c === spec.id_column ? "left" : "right"} className="tabular-nums">
                        {typeof v === "number" && !Number.isInteger(v) ? v.toFixed(4) : String(v ?? "—")}
                      </Td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </Table>
        </Group>
      </Section>
    </div>
  );
}

/** "Area under the ROC curve (AUC)" → "AUC"; labels without an abbreviation stay whole. */
function shortMetric(label: string): string {
  const m = label.match(/\(([^)\s]+)\)\s*$/);
  return m ? m[1] : label;
}

/** Best first by the shown score; failed and skipped models last. */
function ordered(candidates: Candidate[], higherIsBetter: boolean): Candidate[] {
  return [...candidates].sort((a, b) => {
    const x = shownScore(a), y = shownScore(b);
    if (x === null || y === null) return x === null ? (y === null ? 0 : 1) : -1;
    return higherIsBetter ? y - x : x - y;
  });
}
