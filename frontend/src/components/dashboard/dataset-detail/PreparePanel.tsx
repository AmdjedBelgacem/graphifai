"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Code2, Loader2, Plus, Save, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { DataPreviewTable } from "@/components/dashboard/DataPreviewTable";
import { Section, Group, Field, Notice, NativeSelect, TextArea, TextInput, Tag, CodeBlock } from "@/components/workbench";

/* Shapes written by backend/app/services/quality.py and recipes.py */
type Step = { op: string } & Record<string, unknown>;
interface QualityIssue {
  kind: string; severity: "high" | "medium" | "low"; column: string | null; count: number | null; share: number;
  message: string; fix: Step | null; penalty: number;
}
interface Quality { score: number; rows: number; columns: number; issues: QualityIssue[]; summary: string; method: string }
interface StepReport {
  step: number; op: string; label: string; rows_before: number; rows_after: number;
  columns_added: string[]; columns_removed: string[]; missing_before: number; missing_after: number;
}
interface PreviewResult {
  rows: Array<Record<string, unknown>>; columns: { name: string; dtype: string; missing: number; unique: number }[];
  row_count: number; source_rows: number; steps: StepReport[];
}
interface Operations {
  operations: Record<string, string>; filter_operators: string[]; arithmetic: string[]; unary: string[];
  aggregations: string[]; date_parts: string[]; casts: string[]; fill_strategies: string[]; text_cases: string[]; joins: string[];
}

type FieldKind = "column" | "columns" | "select" | "text" | "number" | "value" | "mapping" | "dataset";
interface FieldSpec { key: string; label: string; kind: FieldKind; options?: (ops: Operations) => string[]; optional?: boolean; hint?: string }

const FIELDS: Record<string, FieldSpec[]> = {
  drop_columns: [{ key: "columns", label: "Columns to remove", kind: "columns" }],
  keep_columns: [{ key: "columns", label: "Columns to keep", kind: "columns" }],
  rename: [{ key: "mapping", label: "Renames (old = new, one per line)", kind: "mapping" }],
  cast: [{ key: "column", label: "Column", kind: "column" }, { key: "to", label: "New type", kind: "select", options: (o) => o.casts }],
  fill_missing: [
    { key: "columns", label: "Columns", kind: "columns" },
    { key: "strategy", label: "Fill with", kind: "select", options: (o) => o.fill_strategies },
    { key: "value", label: "Value (for constant)", kind: "value", optional: true },
  ],
  drop_missing: [{ key: "columns", label: "Only check these columns (optional)", kind: "columns", optional: true }],
  filter_rows: [
    { key: "column", label: "Column", kind: "column" },
    { key: "operator", label: "Condition", kind: "select", options: (o) => o.filter_operators },
    { key: "value", label: "Value (lists: a, b, c · between: low, high)", kind: "value", optional: true },
  ],
  drop_duplicates: [{ key: "columns", label: "Compare only these columns (optional)", kind: "columns", optional: true }],
  clip: [
    { key: "column", label: "Column", kind: "column" },
    { key: "lower", label: "Lowest value", kind: "number", optional: true },
    { key: "upper", label: "Highest value", kind: "number", optional: true },
  ],
  derive: [
    { key: "name", label: "New column name", kind: "text" },
    { key: "column", label: "From column", kind: "column" },
    { key: "operation", label: "Operation", kind: "select", options: (o) => [...o.arithmetic, ...o.unary] },
    { key: "other_column", label: "With column (optional)", kind: "column", optional: true },
    { key: "value", label: "Or with number", kind: "number", optional: true },
  ],
  date_parts: [{ key: "column", label: "Date column", kind: "column" }],
  bin: [
    { key: "column", label: "Column", kind: "column" },
    { key: "bins", label: "Number of ranges", kind: "number" },
    { key: "method", label: "Ranges", kind: "select", options: () => ["equal_width", "quantile"] },
  ],
  replace: [{ key: "column", label: "Column", kind: "column" }, { key: "mapping", label: "Replacements (old = new, one per line)", kind: "mapping" }],
  text_case: [{ key: "columns", label: "Columns", kind: "columns" }, { key: "case", label: "Change", kind: "select", options: (o) => o.text_cases }],
  sort: [{ key: "columns", label: "Sort by", kind: "columns" }],
  sample: [{ key: "n", label: "Rows to keep", kind: "number" }],
  join: [
    { key: "dataset_id", label: "Other dataset", kind: "dataset" },
    { key: "left_on", label: "Key column(s) here", kind: "columns" },
    { key: "right_on", label: "Key column(s) there (names)", kind: "text", hint: "Comma-separated" },
    { key: "how", label: "Keep", kind: "select", options: (o) => o.joins },
  ],
  aggregate: [
    { key: "group_by", label: "Group by", kind: "columns" },
    { key: "aggregations", label: "Summaries (column = sum, mean … one per line)", kind: "mapping" },
  ],
  one_hot: [{ key: "column", label: "Column", kind: "column" }],
};

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

function parseValue(raw: string, operator?: unknown): unknown {
  const t = raw.trim();
  const one = (v: string) => (v !== "" && !Number.isNaN(Number(v)) ? Number(v) : v);
  if (operator === "in" || operator === "not_in" || operator === "between") return t.split(",").map((v) => one(v.trim()));
  if (t === "true" || t === "false") return t === "true";
  return one(t);
}

function parseMapping(raw: string, listValues = false): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  raw.split("\n").forEach((line) => {
    const i = line.indexOf("=");
    if (i < 1) return;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    out[k] = listValues ? v.split(",").map((x) => x.trim()).filter(Boolean) : v;
  });
  return out;
}

function describe(step: Step): string {
  const parts = Object.entries(step).filter(([k]) => k !== "op").map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
  return parts.join(" · ");
}

function StepForm({ ops, columns, datasets, onAdd }: {
  ops: Operations; columns: string[]; datasets: { id: string; name: string }[]; onAdd: (s: Step) => void;
}) {
  const [op, setOp] = useState("fill_missing");
  const [values, setValues] = useState<Record<string, string | string[]>>({});
  const fields = FIELDS[op] ?? [];
  const set = (k: string, v: string | string[]) => setValues({ ...values, [k]: v });

  const build = (): Step | null => {
    const step: Step = { op };
    for (const f of fields) {
      const raw = values[f.key];
      if (raw == null || raw === "" || (Array.isArray(raw) && raw.length === 0)) {
        if (!f.optional) { toast.error(`${f.label} is required`); return null; }
        continue;
      }
      if (f.kind === "number") step[f.key] = Number(raw);
      else if (f.kind === "value") step[f.key] = parseValue(String(raw), values.operator);
      else if (f.kind === "mapping") step[f.key] = parseMapping(String(raw), op === "aggregate");
      else if (f.key === "right_on") step[f.key] = String(raw).split(",").map((s) => s.trim()).filter(Boolean);
      else step[f.key] = raw;
    }
    return step;
  };

  return (
    <Group padded className="space-y-4">
      <div className="grid gap-3 @2xl:grid-cols-3">
        <Field label="Step" htmlFor="step-op">
          <NativeSelect id="step-op" data-tour="prepare-step" value={op} onChange={(e) => { setOp(e.target.value); setValues({}); }}>
            {Object.entries(ops.operations).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </NativeSelect>
        </Field>
        {fields.map((f) => {
          const id = `step-${f.key}`;
          return (
            <Field key={f.key} label={f.label} htmlFor={id} hint={f.hint}
                   className={f.kind === "mapping" || f.kind === "columns" ? "@2xl:col-span-2" : undefined}>
              {f.kind === "column" && (
                <NativeSelect id={id} value={(values[f.key] as string) ?? ""} onChange={(e) => set(f.key, e.target.value)}>
                  <option value="">{f.optional ? "None" : "Choose"}</option>
                  {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                </NativeSelect>
              )}
              {f.kind === "columns" && (
                <NativeSelect id={id} multiple className="h-24"
                        value={(values[f.key] as string[]) ?? []}
                        onChange={(e) => set(f.key, Array.from(e.target.selectedOptions).map((o) => o.value))}>
                  {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                </NativeSelect>
              )}
              {f.kind === "select" && (
                <NativeSelect id={id} value={(values[f.key] as string) ?? ""} onChange={(e) => set(f.key, e.target.value)}>
                  <option value="">Choose</option>
                  {(f.options?.(ops) ?? []).map((o) => <option key={o} value={o}>{o.replace(/_/g, " ")}</option>)}
                </NativeSelect>
              )}
              {f.kind === "dataset" && (
                <NativeSelect id={id} value={(values[f.key] as string) ?? ""} onChange={(e) => set(f.key, e.target.value)}>
                  <option value="">Choose</option>
                  {datasets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </NativeSelect>
              )}
              {(f.kind === "text" || f.kind === "number" || f.kind === "value") && (
                <TextInput id={id} type={f.kind === "number" ? "number" : "text"}
                       value={(values[f.key] as string) ?? ""} onChange={(e) => set(f.key, e.target.value)} />
              )}
              {f.kind === "mapping" && (
                <TextArea id={id} rows={3} className="font-mono"
                          value={(values[f.key] as string) ?? ""} onChange={(e) => set(f.key, e.target.value)}
                          placeholder={op === "aggregate" ? "revenue = sum, mean" : "old = new"} />
              )}
            </Field>
          );
        })}
      </div>
      <Button size="sm" variant="secondary" data-tour="prepare-add" onClick={() => { const s = build(); if (s) { onAdd(s); setValues({}); } }}>
        <Plus className="h-3.5 w-3.5" />Add step
      </Button>
    </Group>
  );
}

export function PreparePanel({ slug, datasetId, datasetName, parentId, recipe }: {
  slug: string; datasetId: string; datasetName?: string; parentId?: string | null;
  recipe?: { steps: Step[]; report?: StepReport[] } | null;
}) {
  const router = useRouter();
  const [steps, setSteps] = useState<Step[]>([]);
  const [name, setName] = useState(`${datasetName ?? "dataset"} (prepared)`);
  const [code, setCode] = useState<string | null>(null);
  const base = `/workspaces/${slug}/datasets`;

  const quality = useQuery({ queryKey: ["quality", datasetId], queryFn: () => apiClient.get<Quality>(`${base}/${datasetId}/quality`) });
  const ops = useQuery({ queryKey: ["recipe-ops"], queryFn: () => apiClient.get<Operations>(`${base}/recipe/operations`), staleTime: Infinity });
  const preview = useQuery({ queryKey: ["dataset-preview", datasetId], queryFn: () => apiClient.get<{ columns: string[] }>(`${base}/${datasetId}/preview?rows=1`) });
  const datasets = useQuery({ queryKey: ["datasets", slug], queryFn: () => apiClient.get<{ data: { id: string; name: string }[] }>(`${base}?limit=500`) });

  const run = useMutation({ mutationFn: (s: Step[]) => apiClient.post<PreviewResult>(`${base}/${datasetId}/recipe/preview`, { body: { steps: s } }) });
  const save = useMutation({
    mutationFn: () => apiClient.post<{ id: string; row_count: number }>(`${base}/${datasetId}/recipe/apply`, { body: { steps, name } }),
    onSuccess: (r) => {
      toast.success("Prepared dataset saved", { description: `${r.row_count.toLocaleString()} rows. Analysis is running.` });
      router.push(`/w/${slug}/studio/data/${r.id}`);
    },
    onError: (e) => toast.error("Could not save", { description: e instanceof Error ? e.message : undefined }),
  });
  const exportCode = useMutation({
    mutationFn: () => apiClient.post<{ code: string }>(`${base}/${datasetId}/recipe/python`, { body: { steps } }),
    onSuccess: (r) => setCode(r.code),
  });

  const update = (next: Step[]) => { setSteps(next); setCode(null); if (next.length) run.mutate(next); else run.reset(); };
  const move = (i: number, d: -1 | 1) => {
    const next = [...steps];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    update(next);
  };
  const columns = run.data?.columns.map((c) => c.name) ?? preview.data?.columns ?? [];
  const q = quality.data;

  const sevTone = { high: "destructive", medium: "warning", low: "neutral" } as const;

  return (
    <div className="space-y-8">
      {parentId && recipe && (
        <Notice tone="info" title="Prepared dataset">
          Made from{" "}
          <button className="text-link hover:underline" onClick={() => router.push(`/w/${slug}/studio/data/${parentId}`)}>its source dataset</button>{" "}
          with {recipe.steps.length} step{recipe.steps.length === 1 ? "" : "s"}:
          <ol className="mt-1.5 list-decimal space-y-0.5 pl-5">
            {recipe.steps.map((s, i) => <li key={i}><span className="text-foreground">{s.op.replace(/_/g, " ")}</span> {describe(s)}</li>)}
          </ol>
        </Notice>
      )}

      <Section
        tour="prepare-problems"
        title="Problems found"
        description={q ? <>{q.summary} <span title={q.method} className="cursor-help underline decoration-dotted">How is this scored?</span></> : undefined}
        actions={q && <span className="text-callout tabular-nums text-muted-foreground">Score <span className="font-semibold text-foreground">{q.score.toFixed(1)}</span> / 100</span>}
      >
        {quality.isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        {q && (
          <Group rows>
            {[...q.issues].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.penalty - a.penalty).map((issue, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                <Tag tone={sevTone[issue.severity]} className="w-16 justify-center capitalize">{issue.severity}</Tag>
                <p className="min-w-0 flex-1 text-callout text-foreground">{issue.message}</p>
                {issue.fix && (
                  <Button size="sm" variant="ghost" className="shrink-0 text-primary" onClick={() => update([...steps, issue.fix as Step])}>
                    <Wand2 className="h-3.5 w-3.5" />Add fix
                  </Button>
                )}
              </div>
            ))}
            {q.issues.length === 0 && <p className="px-4 py-3 text-callout text-muted-foreground">No problems found.</p>}
          </Group>
        )}
      </Section>

      <Section
        tour="prepare-recipe"
        title="Recipe"
        description="Steps run in order on a copy. Saving creates a new dataset that remembers this one as its source, so models trained on it stay reproducible."
      >
        {steps.length > 0 && (
          <Group rows>
            {steps.map((s, i) => {
              const report = run.data?.steps[i];
              return (
                <div key={i} className="flex items-center gap-2 px-4 py-2">
                  <span className="w-5 text-subhead tabular-nums text-muted-foreground">{i + 1}</span>
                  <span className="text-callout font-medium">{ops.data?.operations[s.op] ?? s.op}</span>
                  <span className="min-w-0 flex-1 truncate text-subhead text-muted-foreground" title={describe(s)}>{describe(s)}</span>
                  {report && (
                    <span className="shrink-0 text-subhead tabular-nums text-muted-foreground">
                      {report.rows_before !== report.rows_after ? `${report.rows_before} → ${report.rows_after} rows` : `${report.rows_after} rows`}
                    </span>
                  )}
                  <Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label="Remove step" onClick={() => update(steps.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              );
            })}
          </Group>
        )}
        {ops.data && (
          <StepForm ops={ops.data} columns={columns} datasets={(datasets.data?.data ?? []).filter((d) => d.id !== datasetId)}
                    onAdd={(s) => update([...steps, s])} />
        )}
        {run.error && <Notice tone="destructive">{run.error instanceof Error ? run.error.message : "Preview failed"}</Notice>}
      </Section>

      {run.data && (
        <Section
          title="Result"
          description={`${run.data.row_count.toLocaleString()} rows (from ${run.data.source_rows.toLocaleString()}) · ${run.data.columns.length} columns`}
          actions={
            <>
              <TextInput aria-label="Name of the new dataset" className="h-7 w-56" value={name} onChange={(e) => setName(e.target.value)} />
              <Button size="sm" variant="primary" disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>
                <Save className="h-3.5 w-3.5" />{save.isPending ? "Saving…" : "Save as new dataset"}
              </Button>
              <Button size="sm" variant="secondary" disabled={exportCode.isPending} onClick={() => exportCode.mutate()}>
                <Code2 className="h-3.5 w-3.5" />Python
              </Button>
            </>
          }
        >
          <DataPreviewTable columns={run.data.columns.map((c) => c.name)} rows={run.data.rows} totalRows={run.data.row_count}
                            displayedRows={run.data.rows.length} maxHeight="360px" />
          {code && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-subhead text-muted-foreground">The same recipe as a pandas function: call <code className="font-mono">prepare(df)</code>.</p>
                <Button size="sm" variant="ghost" onClick={() => { navigator.clipboard.writeText(code); toast.success("Copied"); }}>Copy</Button>
              </div>
              <CodeBlock code={code} />
            </div>
          )}
        </Section>
      )}
    </div>
  );
}
