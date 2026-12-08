/** Competition mode: types of the API's snake_case payloads and small helpers. */

export type Output = "value" | "label" | "probability" | "probabilities" | "ranked";
export type Scheme = "auto" | "kfold" | "group" | "time";

export interface CompetitionSpec {
  task: "classification" | "regression" | null;
  target: string | null;
  id_column: string | null;
  prediction_columns: string[];
  output: Output | null;
  metric: string | null;
  k: number | null;
  positive_class: string | null;
  classes: string[];
  n_classes: number | null;
  validation: { scheme: Scheme; group_column: string | null; time_column: string | null };
  title?: string | null;
  summary?: string | null;
  source?: Record<string, string>;
  notes?: string[];
  files?: Partial<Record<"train" | "test" | "sample", { columns: string[]; rows: number }>>;
}

export interface Check {
  check: string;
  ok: boolean;
  detail: string;
}

export interface Scored {
  score: number | null;
  mean: number | null;
  std: number | null;
  folds?: number[];
  fold_scores?: number[];
}

export interface Candidate extends Partial<Scored> {
  name: string;
  key: string;
  label: string;
  seconds?: number;
  params?: Record<string, unknown>;
  tuned?: { trials: number; improved: boolean; default_score: number | null; seconds: number };
  skipped?: string;
  error?: string;
}

export interface Report {
  spec: CompetitionSpec;
  metric: { key: string; label: string; higher_is_better: boolean };
  data: { train_rows: number; test_rows: number; dropped_rows: number; class_counts: Record<string, number> | null };
  columns: { used: string[]; dropped: Record<string, string>; roles: Record<string, string[]> };
  validation: { scheme: Scheme; reason: string; folds: number; group_column?: string; time_column?: string };
  adversarial: {
    auc: number;
    verdict: string;
    detail: string;
    rows: [number, number];
    top_features: { feature: string; share: number }[];
  } | null;
  candidates: Candidate[];
  blend: {
    weights: { name: string; label: string; weight: number }[];
    best_single: { name: string; score: number | null; mean?: number | null };
    post_process: { kind: "threshold" | "cutpoints"; value?: number; values?: number[]; oof_before: number; oof_after: number } | null;
    balanced_classes: boolean;
    log_target: boolean;
  };
  estimate: Scored & {
    low: number | null;
    high: number | null;
    note: string;
    baseline: Scored & { description: string };
  };
  submission: { rows: number; columns: string[]; checks: Check[]; valid: boolean; preview: Record<string, unknown>[] };
  timings: Record<string, number>;
}

/** Set when the competition was imported from Kaggle (POST /competitions/from-kaggle). */
export interface KaggleInfo {
  competition: string;
  title?: string | null;
  url?: string | null;
  metric?: string | null;
  deadline?: string | null;
  max_daily_submissions?: number | null;
  kernels_only?: boolean | null;
  submissions_disabled?: boolean | null;
  picked?: Partial<Record<"train" | "test" | "sample", string>> | null;
  left_out?: string[] | null;
  submissions?: { ref: string | null; message: string; at: string; username: string | null }[] | null;
}

export interface Competition {
  id: string;
  name: string;
  status: "draft" | "importing" | "queued" | "running" | "completed" | "failed";
  progress: number;
  message: string | null;
  error_message: string | null;
  metric: string | null;
  metric_label: string | null;
  higher_is_better: boolean | null;
  estimate: number | null;
  estimate_std: number | null;
  submission_valid: boolean | null;
  train_dataset_id: string | null;
  test_dataset_id: string | null;
  sample_dataset_id: string | null;
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  kaggle?: KaggleInfo | null;
  brief?: string;
  spec?: CompetitionSpec;
  settings?: { time_budget?: number; folds?: number; max_trials?: number };
  report?: Report | null;
}

export interface MetricInfo {
  key: string;
  label: string;
  task: "classification" | "regression";
  higher_is_better: boolean;
  needs: "value" | "label" | "proba" | "ranked";
  binary_only: boolean;
}

export const OUTPUT_LABEL: Record<Output, string> = {
  value: "A number per row",
  label: "One class per row",
  probability: "Probability of one class",
  probabilities: "One probability per class",
  ranked: "Top-k classes, ranked",
};

export const SCHEME_LABEL: Record<Scheme, string> = {
  auto: "Automatic (match the test file)",
  kfold: "Shuffled folds",
  group: "Groups never split",
  time: "Later rows validated on earlier ones",
};

export const SOURCE_LABEL: Record<string, string> = {
  brief: "From the brief",
  files: "From the files",
  ai: "Read by AI",
  default: "Usual default",
};

/** Scores: 4 decimals, tabular. */
export function fmtScore(value: number | null | undefined, digits = 4): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "—" : value.toFixed(digits);
}

export function fmtSeconds(s: number | null | undefined): string {
  if (s === null || s === undefined || !Number.isFinite(s)) return "—";
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  const rest = Math.round(s % 60);
  if (m < 60) return rest ? `${m} min ${rest} s` : `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 60)} h`;
}

/** Download an authenticated API file (submission, notebook, deck). */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const token = (await import("@/stores/authStore")).useAuthStore.getState().accessToken;
  const baseUrl = process.env.NEXT_PUBLIC_API_URL || "/api/v1";
  const res = await fetch(`${baseUrl}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Download failed" }));
    throw new Error(err.detail || "Download failed");
  }
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function competitionStatus(c: Pick<Competition, "status" | "submission_valid">): {
  status: string;
  label: string;
} {
  switch (c.status) {
    case "draft":
      return { status: "pending", label: "Check the setup" };
    case "importing":
      return { status: "running", label: "Importing" };
    case "queued":
      return { status: "queued", label: "Queued" };
    case "running":
      return { status: "running", label: "Running" };
    case "failed":
      return { status: "failed", label: "Failed" };
    default:
      return c.submission_valid === false
        ? { status: "warning", label: "Check the submission" }
        : { status: "completed", label: "Submission ready" };
  }
}

/** The number shown for a model: the mean of its fold scores, like the headline estimate (pooled score for old reports). */
export function shownScore(c: { mean?: number | null; score?: number | null } | undefined | null): number | null {
  if (!c) return null;
  return c.mean ?? c.score ?? null;
}
