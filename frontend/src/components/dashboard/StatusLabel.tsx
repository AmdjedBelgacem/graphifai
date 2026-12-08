import { cn } from "@/lib/utils";

type Tone = "success" | "warning" | "destructive" | "info" | "neutral";

const STATUS_TONE: Record<string, { tone: Tone; label: string }> = {
  completed: { tone: "success", label: "Ready" },
  ready: { tone: "success", label: "Ready" },
  analyzed: { tone: "success", label: "Ready" },
  deployed: { tone: "success", label: "Deployed" },
  healthy: { tone: "success", label: "Healthy" },
  ok: { tone: "success", label: "Healthy" },
  running: { tone: "info", label: "Training" },
  training: { tone: "info", label: "Training" },
  processing: { tone: "info", label: "Processing" },
  analyzing: { tone: "info", label: "Analyzing" },
  pending: { tone: "neutral", label: "Queued" },
  queued: { tone: "neutral", label: "Queued" },
  uploaded: { tone: "neutral", label: "Uploaded" },
  warning: { tone: "warning", label: "Drifting" },
  drift: { tone: "warning", label: "Drifting" },
  alert: { tone: "destructive", label: "Alert" },
  failed: { tone: "destructive", label: "Failed" },
  error: { tone: "destructive", label: "Failed" },
  cancelled: { tone: "neutral", label: "Cancelled" },
};

const TONE_CLASS: Record<Tone, { text: string; dot: string }> = {
  success: { text: "text-success", dot: "bg-success" },
  warning: { text: "text-warning", dot: "bg-warning" },
  destructive: { text: "text-destructive", dot: "bg-destructive" },
  info: { text: "text-primary", dot: "bg-primary" },
  neutral: { text: "text-muted-foreground", dot: "bg-muted-foreground" },
};

/** A status always pairs its colour with a word (never colour alone). */
export function StatusLabel({
  status,
  label,
  tone,
  className,
}: {
  status?: string | null;
  label?: string;
  tone?: Tone;
  className?: string;
}) {
  const known = STATUS_TONE[(status || "").toLowerCase()];
  const t = tone ?? known?.tone ?? "neutral";
  const text = label ?? known?.label ?? (status ? status.charAt(0).toUpperCase() + status.slice(1) : "—");
  const pulsing = t === "info";
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-semibold", TONE_CLASS[t].text, className)}>
      <span className="relative flex h-2 w-2">
        {pulsing && <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", TONE_CLASS[t].dot)} />}
        <span className={cn("relative inline-flex h-2 w-2 rounded-full", TONE_CLASS[t].dot)} />
      </span>
      {text}
    </span>
  );
}

/** The score a model is judged by: f1_macro (classification) or r2 (regression / forecast). */
export function primaryMetric(
  task: string | null | undefined,
  metrics: Record<string, unknown> | null | undefined
): { key: string; label: string; value: number | null } {
  const m = metrics || {};
  const num = (k: string) => (typeof m[k] === "number" && Number.isFinite(m[k] as number) ? (m[k] as number) : null);
  if (task === "classification") {
    if (num("f1_macro") != null) return { key: "f1_macro", label: "F1 (macro)", value: num("f1_macro") };
    return { key: "accuracy", label: "Accuracy", value: num("accuracy") };
  }
  if (num("r2") != null) return { key: "r2", label: "R²", value: num("r2") };
  return { key: "r2", label: "R²", value: null };
}
