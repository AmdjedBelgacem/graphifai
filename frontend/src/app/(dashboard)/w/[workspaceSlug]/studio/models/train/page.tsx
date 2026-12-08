"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState, useMemo, useId, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Database, Loader2, Sparkles, Table2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { cn, formatBytes } from "@/lib/utils";
import { useTrainingProgress } from "@/hooks/useTrainingProgress";
import { usePlatform } from "@/lib/platform";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/motion";
import {
  MainPane,
  InspectorSection,
  Properties,
  Section,
  Group,
  Notice,
  EmptyState,
  Field,
  Table,
  Th,
  Td,
  InlineBar,
  Tag,
  NativeSelect,
  TextInput,
  RowDot,
  statusTone,
} from "@/components/workbench";

interface DatasetDetail {
  id: string;
  name: string;
  row_count: number | null;
  column_count: number | null;
  file_size_bytes: number;
  status: string;
  columns_meta: Array<{
    name: string;
    dtype: string;
    missing_count: number;
    missing_pct: number;
    unique_count: number;
    mean?: number;
    std?: number;
    min?: number;
    max?: number;
    top_values?: Array<{ value: string; count: number; pct: number }> | Record<string, number>;
  }> | null;
}

interface TargetAnalysisResponse {
  task?: string;
  features: { column: string; strength: number | null; measure: string; kind?: string }[];
  left_out?: Record<string, string>;
  text_columns?: string[];
  warnings?: string[];
}

const STEPS = [
  { number: 1, label: "Data" },
  { number: 2, label: "Target" },
  { number: 3, label: "Inputs" },
  { number: 4, label: "Review" },
];

const STEP_TITLES: Record<number, string> = {
  1: "Which data?",
  2: "What should it predict?",
  3: "What can it learn from?",
  4: "Review and train",
};

const KIND_LABEL: Record<string, string> = {
  binary: "Yes / no",
  float64: "Number",
  int64: "Whole number",
  categorical: "Category",
};

const LEFT_OUT_LABEL: Record<string, string> = {
  identifier: "Identifier",
  constant: "One value",
  empty: "Empty",
};

function fmtSeconds(s: number) {
  if (s < 60) return `${s} s`;
  const m = s / 60;
  return `${Number.isInteger(m) ? m : m.toFixed(1)} min`;
}

/** A labelled native range input (the shared `.what-if-slider` style). */
function Range({
  label,
  value,
  display,
  min,
  max,
  step = 1,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  display: React.ReactNode;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  hint?: React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-subhead font-medium text-foreground">{label}</label>
        <span className="text-subhead font-semibold tabular-nums text-foreground">{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="what-if-slider w-full"
      />
      {hint && <p className="text-subhead text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** A labelled select whose id is unique per mount (the inspector can be mounted twice). */
function SelectField({
  label,
  hint,
  value,
  onChange,
  children,
  tour,
}: {
  label: string;
  hint?: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
  /** A `data-tour` id for the tutorial. */
  tour?: string;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} htmlFor={id} tour={tour}>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </NativeSelect>
    </Field>
  );
}

export default function TrainModelPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const slug = params.workspaceSlug as string;
  const presetDataset = searchParams.get("dataset") || "";
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(presetDataset);
  const [selectedTarget, setSelectedTarget] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentStep, setCurrentStep] = useState(presetDataset ? 2 : 1);
  const [useAutoML, setUseAutoML] = useState(true);
  const [selectedAlgorithm, setSelectedAlgorithm] = useState("random_forest");
  const [timeBudget, setTimeBudget] = useState(300);
  const [testSplit, setTestSplit] = useState(0.2);
  const [tune, setTune] = useState(false);
  const [tuningTrials, setTuningTrials] = useState(30);
  const [excludedFeatures, setExcludedFeatures] = useState<Set<string>>(new Set());
  const [modelName, setModelName] = useState("");
  const [training, setTraining] = useState(false);
  const [dateColumn, setDateColumn] = useState("");
  const [forecastHorizon, setForecastHorizon] = useState(30);
  const [seriesColumn, setSeriesColumn] = useState("");
  const [knownColumns, setKnownColumns] = useState<string[]>([]);
  const [textTopics, setTextTopics] = useState(0);
  const [imageEncoder, setImageEncoder] = useState<"handmade" | "resnet18">("handmade");
  const [textEncoder, setTextEncoder] = useState<"tfidf" | "distilbert">("tfidf");
  const [encoderEpochs, setEncoderEpochs] = useState(0);
  const [groupColumn, setGroupColumn] = useState("");
  const [trainedModelId, setTrainedModelId] = useState<string | null>(null);
  // The hosted test deployment caps the budget (each job must fit in one function call) and has no live stream.
  const platform = usePlatform();
  const budgetMax = platform.limits.train_time_budget_max;
  useEffect(() => setTimeBudget((t) => Math.min(t, budgetMax)), [budgetMax]);
  const { progress, connected: sseConnected, error: sseError } = useTrainingProgress(
    platform.features.live_progress ? trainedModelId : null
  );
  const nameId = useId();

  // The algorithm list comes from the backend registry (app/services/estimators.py).
  const { data: algorithmList } = useQuery({
    queryKey: ["algorithms", slug],
    queryFn: () => apiClient.get<{ data: Array<{ key: string; label: string; tasks: string[]; family: string; note: string; tunable: boolean }> }>(
      `/workspaces/${slug}/models/algorithms`),
    staleTime: Infinity,
  });
  const ALGORITHMS = (algorithmList?.data ?? [
    { key: "random_forest", label: "Random Forest", tasks: ["classification", "regression"], family: "tree", note: "", tunable: true },
  ]).map((a) => ({ value: a.key, label: a.label, note: a.note, tasks: a.tasks, tunable: a.tunable }));
  const selectedInfo = ALGORITHMS.find((a) => a.value === selectedAlgorithm);
  const canTune = selectedInfo?.tunable ?? false;

  const { data: datasets, isLoading: datasetsLoading } = useQuery({
    queryKey: ["datasets", slug],
    queryFn: () => apiClient.get<{ data: Array<{ id: string; name: string; row_count: number; file_format: string; status: string }> }>(`/workspaces/${slug}/datasets?limit=500`),
  });

  const firstDataset = datasets?.data?.[0];
  const activeDatasetId = selectedDatasetId || firstDataset?.id || "";

  const { data: dataset } = useQuery({
    queryKey: ["dataset", activeDatasetId],
    queryFn: () => apiClient.get<DatasetDetail>(`/workspaces/${slug}/datasets/${activeDatasetId}`),
    enabled: !!activeDatasetId,
  });

  // How strongly each column relates to the chosen target (app/services/target_analysis.py).
  const { data: targetAnalysis, isLoading: targetAnalysisLoading } = useQuery({
    queryKey: ["target-analysis", slug, activeDatasetId, selectedTarget],
    queryFn: () => apiClient.get<TargetAnalysisResponse>(
      `/workspaces/${slug}/datasets/${activeDatasetId}/target-analysis?target=${encodeURIComponent(selectedTarget)}`),
    enabled: Boolean(activeDatasetId && selectedTarget),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const strengthByColumn = useMemo(() => {
    const m = new Map<string, { strength: number; measure: string }>();
    for (const f of targetAnalysis?.features ?? []) {
      if (f.strength != null) m.set(f.column, { strength: f.strength, measure: f.measure });
    }
    return m;
  }, [targetAnalysis]);
  const leftOut = targetAnalysis?.left_out ?? {};
  const textColumns = useMemo(() => new Set(targetAnalysis?.text_columns ?? []), [targetAnalysis]);
  const kindByColumn = useMemo(
    () => new Map((targetAnalysis?.features ?? []).filter((f) => f.kind).map((f) => [f.column, f.kind as string])),
    [targetAnalysis],
  );

  const columns = useMemo(() => {
    if (!dataset?.columns_meta) return [];
    return dataset.columns_meta.map((col) => {
      const dtype = col.dtype || "object";
      const isNumeric = dtype.includes("int") || dtype.includes("float") || dtype.includes("number");
      const isBinary = col.unique_count === 2;

      // Real numbers only: the link to the target comes from the target analysis (once a
      // target is chosen); the bars are the column's most common values from the profile.
      const strength = strengthByColumn.get(col.name);

      let categoricalBars: { label: string; pct: number }[] | undefined;
      if (!isNumeric && col.top_values) {
        if (Array.isArray(col.top_values)) {
          categoricalBars = col.top_values.map((tv) => ({ label: tv.value, pct: tv.pct }));
        } else if (typeof col.top_values === "object") {
          const rows = dataset?.row_count || 0;
          categoricalBars = Object.entries(col.top_values as Record<string, number>).map(([val, count]) => ({
            label: val,
            pct: rows > 0 ? Math.round((count / rows) * 100) : 0,
          }));
        }
      }

      return {
        name: col.name,
        rawDtype: dtype,
        dtype: isBinary ? "binary" : isNumeric ? (dtype.includes("float") ? "float64" : "int64") : "categorical",
        correlation: strength?.strength,
        measure: strength?.measure,
        missingPct: col.missing_pct,
        uniqueCount: Math.round((col.unique_count / (dataset?.row_count || 1)) * 100),
        mean: col.mean !== undefined ? Math.round(col.mean * 100) / 100 : undefined,
        stdDev: col.std !== undefined ? Math.round(col.std * 100) / 100 : undefined,
        categoricalBars,
      };
    });
  }, [dataset, strengthByColumn]);

  const filteredColumns = useMemo(() => {
    if (!searchQuery) return columns;
    return columns.filter((c) =>
      c.name.toLowerCase().includes(searchQuery.toLowerCase()),
    );
  }, [columns, searchQuery]);

  const featureColumns = useMemo(() => {
    return columns.filter((c) => c.name !== selectedTarget);
  }, [columns, selectedTarget]);

  const selectedFeatures = useMemo(() => {
    return featureColumns.filter((c) => !excludedFeatures.has(c.name));
  }, [featureColumns, excludedFeatures]);

  const toggleFeature = (name: string) => {
    setExcludedFeatures((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const pickDataset = (id: string) => {
    if (id === activeDatasetId) {
      setCurrentStep(2);
      return;
    }
    // Column choices belong to one dataset: never send another dataset's names to /train.
    setSelectedDatasetId(id);
    setSelectedTarget("");
    setExcludedFeatures(new Set());
    setDateColumn("");
    setSeriesColumn("");
    setKnownColumns([]);
    setGroupColumn("");
    setSearchQuery("");
    setCurrentStep(2);
  };

  const pickTarget = (name: string) => {
    setSelectedTarget(name);
    if (dateColumn === name) setDateColumn("");
    if (seriesColumn === name) setSeriesColumn("");
    if (groupColumn === name) setGroupColumn("");
    setKnownColumns((k) => k.filter((c) => c !== name));
    setCurrentStep(3);
  };

  const canReach = (step: number) =>
    step === 1 ||
    (step === 2 && !!activeDatasetId) ||
    (step === 3 && !!selectedTarget) ||
    (step === 4 && !!selectedTarget && selectedFeatures.length > 0);

  const goToStep = (step: number) => {
    if (!canReach(step)) return;
    if (step > 1 && !selectedDatasetId && activeDatasetId) setSelectedDatasetId(activeDatasetId);
    setCurrentStep(step);
  };

  // What training will do with this target (the same rules as the backend's features.infer_task).
  const targetMeta = dataset?.columns_meta?.find((c) => c.name === selectedTarget);
  const task = dateColumn ? "regression" : targetAnalysis?.task;
  const strategy = !selectedTarget
    ? "—"
    : dateColumn
      ? `Forecast (${forecastHorizon} step${forecastHorizon === 1 ? "" : "s"} ahead)`
      : task === "regression"
        ? "Regression"
        : task === "classification"
          ? (targetMeta?.unique_count === 2 ? "Binary classification" : "Multi-class classification")
          : "—";
  const primaryMetric = !task ? "—" : task === "regression" ? "R² (test rows)" : "F1, macro average (test rows)";
  // Smallest class share, from the profile's value counts: below 15% training balances the classes.
  const smallestShare = useMemo(() => {
    if (task !== "classification" || !targetMeta?.top_values || Array.isArray(targetMeta.top_values)) return null;
    const counts = Object.values(targetMeta.top_values as Record<string, number>);
    const total = counts.reduce((a, b) => a + b, 0);
    return counts.length >= 2 && total > 0 ? Math.min(...counts) / total : null;
  }, [task, targetMeta]);

  const startTraining = async () => {
    setTraining(true);
    try {
      const payload: Record<string, unknown> = {
        name: modelName || `${dataset?.name ?? "model"}_model`,
        training_dataset_id: activeDatasetId,
        target_column: selectedTarget,
        feature_columns: selectedFeatures.map((f) => f.name),
        task: "auto",
        algorithm: selectedAlgorithm,
        use_automl: useAutoML,
        time_budget: timeBudget,
        test_split: testSplit,
      };
      if (!useAutoML && tune && canTune) {
        payload.tune = true;
        payload.tuning_trials = tuningTrials;
      }
      if (groupColumn && !dateColumn) {
        payload.group_column = groupColumn;
      }
      if (dateColumn) {
        payload.date_column = dateColumn;
        payload.forecast_horizon = forecastHorizon;
        if (seriesColumn) payload.series_column = seriesColumn;
        if (knownColumns.length) payload.known_columns = knownColumns;
      }
      if (textTopics > 0) {
        payload.text_topics = textTopics;
      }
      if (imageEncoder !== "handmade") payload.image_encoder = imageEncoder;
      if (textEncoder !== "tfidf") payload.text_encoder = textEncoder;
      if ((imageEncoder !== "handmade" || textEncoder !== "tfidf") && encoderEpochs > 0) {
        payload.encoder_epochs = encoderEpochs;
      }
      const result = await apiClient.post<{ id: string }>(
        `/workspaces/${slug}/models/train`,
        { body: payload },
      );
      toast.success("Training started!", {
        description: `Model ${modelName || dataset?.name + "_model"} is now training.`,
      });
      setTrainedModelId(result.id);
      queryClient.invalidateQueries({ queryKey: ["models", slug] });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to start training";
      toast.error("Training failed", { description: msg });
    } finally {
      setTraining(false);
    }
  };

  // One step-aware button in the header: it works at every width (the inspector is a slide-over below 1440 px).
  const onContinue = () => {
    if (currentStep === 1) {
      if (!activeDatasetId) {
        toast.error("Please choose a dataset");
        return;
      }
      // Pin the fallback (first) dataset so a list refetch can't swap it under the chosen target.
      setSelectedDatasetId(activeDatasetId);
      setCurrentStep(2);
    } else if (currentStep === 2) {
      if (!selectedTarget) {
        toast.error("Please select a target column");
        return;
      }
      setCurrentStep(3);
    } else if (currentStep === 3) {
      if (selectedFeatures.length === 0) {
        toast.error("Select at least one feature");
        return;
      }
      setCurrentStep(4);
    } else if (currentStep === 4 && !trainedModelId && !training) {
      void startTraining();
    }
  };
  const continueDisabled =
    training ||
    (currentStep === 1
      ? !activeDatasetId
      : currentStep === 2
        ? !selectedTarget
        : currentStep === 3
          ? selectedFeatures.length === 0
          : false);

  const dateCandidates = columns.filter(
    (c) => c.rawDtype.includes("datetime") || c.name.toLowerCase().includes("date") || c.name.toLowerCase().includes("time"),
  );
  const usesEncoder = imageEncoder !== "handmade" || textEncoder !== "tfidf";

  /* ─────────────────────────── Inspector: the configuration ─────────────────────────── */
  const inspector = (
    <>
      <InspectorSection title="Plan" tour="train-config-plan">
        <Properties
          items={[
            { label: "Data", value: dataset?.name ?? "—" },
            { label: "Predicts", value: selectedTarget || "—" },
            { label: "Strategy", value: strategy },
            { label: "Scored by", value: primaryMetric },
            { label: "Rows", value: dataset?.row_count != null ? <span className="tabular-nums">{dataset.row_count.toLocaleString()}</span> : "—" },
            {
              label: "Inputs",
              value: <span className="tabular-nums">{selectedFeatures.length || (dataset?.column_count ?? "—")} columns</span>,
            },
            { label: "File size", value: dataset?.file_size_bytes ? formatBytes(dataset.file_size_bytes) : "—" },
          ]}
        />
      </InspectorSection>

      <InspectorSection title="Method" tour="train-method">
        <div className="space-y-3">
          <SegmentedControl<"auto" | "manual">
            ariaLabel="Training method"
            size="sm"
            value={useAutoML ? "auto" : "manual"}
            onChange={(v) => setUseAutoML(v === "auto")}
            options={[
              { value: "auto", label: "AutoML" },
              { value: "manual", label: "Choose algorithm" },
            ]}
            className="w-full [&>button]:flex-1"
          />
          {useAutoML ? (
            <>
              <p className="text-subhead text-muted-foreground">
                Compares algorithms and settings with FLAML (cross-validated), then trains the winner. Falls back to Random
                Forest if the search fails.
              </p>
              <Range
                label="Time budget"
                value={timeBudget}
                display={fmtSeconds(timeBudget)}
                min={60}
                max={budgetMax}
                step={30}
                onChange={setTimeBudget}
                hint={
                  platform.hosted
                    ? `AutoML searches for up to this long, then cross-validates the winner. This test deployment allows at most ${fmtSeconds(budgetMax)}.`
                    : "AutoML searches for up to this long, then cross-validates the winner."
                }
              />
            </>
          ) : (
            <>
              <SelectField
                tour="train-algorithm"
                label="Algorithm"
                value={selectedAlgorithm}
                onChange={setSelectedAlgorithm}
                hint={
                  selectedInfo
                    ? `${selectedInfo.note}${selectedInfo.tasks.length === 1 ? ` (${selectedInfo.tasks[0]} only)` : ""}` || undefined
                    : undefined
                }
              >
                {ALGORITHMS.map((algo) => (
                  <option key={algo.value} value={algo.value} disabled={!!task && !algo.tasks.includes(task)}>
                    {algo.label}
                    {algo.tasks.length === 1 ? ` (${algo.tasks[0]} only)` : ""}
                  </option>
                ))}
              </SelectField>
              {task && selectedInfo && !selectedInfo.tasks.includes(task) && (
                <Notice tone="warning">This algorithm can&apos;t do {task}; training will refuse it.</Notice>
              )}
              {canTune && (
                <div className="space-y-3" data-tour="train-tune">
                  <label className="flex items-center justify-between gap-3">
                    <span className="text-subhead font-medium text-foreground">Tune settings</span>
                    <Switch checked={tune} onCheckedChange={setTune} aria-label="Tune settings" />
                  </label>
                  <p className="text-subhead text-muted-foreground">
                    Searches this algorithm&apos;s settings (Optuna), scoring each try by cross-validation on the training rows
                    only. The defaults are kept unless a try beats them; the test score stays untouched.
                  </p>
                  {tune && (
                    <>
                      <Range label="Tries" value={tuningTrials} display={tuningTrials} min={5} max={100} step={5} onChange={setTuningTrials} />
                      <Range
                        label="Time limit"
                        value={timeBudget}
                        display={`${Math.round(timeBudget / 60)} min`}
                        min={60}
                        max={budgetMax}
                        step={60}
                        onChange={setTimeBudget}
                      />
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </InspectorSection>

      <InspectorSection title="Test rows" tour="train-test-rows">
        <Range
          label="Held out for testing"
          value={Math.round(testSplit * 100)}
          display={`${Math.round(testSplit * 100)}%`}
          min={5}
          max={50}
          step={5}
          onChange={(v) => setTestSplit(v / 100)}
          hint={
            dateColumn
              ? "Forecasts are tested on the latest rows (at least the horizon), never on shuffled ones."
              : "A shuffled (stratified) share of rows the model never sees while training; its scores come from these."
          }
        />
      </InspectorSection>

      <InspectorSection title="Class balance" tour="train-balance">
        {smallestShare !== null && smallestShare < 0.15 ? (
          <Notice tone="warning">
            The rarest value of &apos;{selectedTarget}&apos; is {(smallestShare * 100).toFixed(1)}% of rows. Training balances the
            classes automatically (class weights or sample weights) and reports F1 per class, so the rare class is not ignored.
          </Notice>
        ) : (
          <p className="text-subhead text-muted-foreground">
            Automatic. When the rarest class is under 15% of rows, training balances the classes with class weights or sample
            weights.
            {smallestShare !== null && ` The rarest value here is ${(smallestShare * 100).toFixed(1)}% of rows.`}
          </p>
        )}
      </InspectorSection>

      <InspectorSection title="Forecasting" tour="train-forecast">
        <div className="space-y-4">
          <SelectField
            label="Date column"
            value={dateColumn}
            onChange={setDateColumn}
            hint="Pick a date column to forecast the target forward in time. The model is tested on the latest rows, never on shuffled ones."
          >
            <option value="">None (standard ML)</option>
            {dateCandidates
              .filter((c) => c.name !== selectedTarget)
              .map((c) => (
                <option key={c.name} value={c.name}>{c.name}</option>
              ))}
          </SelectField>
          <Range
            label="Forecast horizon"
            value={forecastHorizon}
            display={`${forecastHorizon} step${forecastHorizon === 1 ? "" : "s"}`}
            min={1}
            max={365}
            onChange={setForecastHorizon}
            hint="How many rows ahead to forecast (days for daily data, months for monthly). The data needs one row per date; other numeric columns are used through their value this many steps back, and text columns are left out."
          />
          {dateColumn && (
            <>
              <SelectField
                label="Series column"
                value={seriesColumn}
                onChange={(v) => {
                  setSeriesColumn(v);
                  setKnownColumns((k) => k.filter((c) => c !== v));
                }}
                hint="For several series in one file (a store, product or region per row): one model learns from all of them, each keeps its own history, and all are tested on the same latest dates."
              >
                <option value="">None (one series)</option>
                {columns.filter((c) => c.name !== selectedTarget && c.name !== dateColumn).map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </SelectField>
              <fieldset className="space-y-1.5">
                <legend className="text-subhead font-medium text-foreground">Known ahead of time</legend>
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  {columns
                    .filter((c) => ![selectedTarget, dateColumn, seriesColumn].includes(c.name))
                    .filter((c) => ["int64", "float64", "binary"].includes(c.dtype))
                    .map((c) => {
                      const on = knownColumns.includes(c.name);
                      return (
                        <button
                          key={c.name}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setKnownColumns((k) => (on ? k.filter((x) => x !== c.name) : [...k, c.name]))}
                          className={cn(
                            "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-subhead transition-colors",
                            on ? "bg-primary text-primary-foreground" : "bg-fill text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {on && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                          {c.name}
                        </button>
                      );
                    })}
                </div>
                <p className="text-subhead text-muted-foreground">
                  Numbers you know for future dates when you forecast (a planned promotion, a holiday flag, a price set in
                  advance). They are used on the date itself, so every forecast must send them.
                </p>
              </fieldset>
            </>
          )}
        </div>
      </InspectorSection>

      <InspectorSection title="Text and images" tour="train-text-images">
        <div className="space-y-4">
          <Range
            label="Topics per text column"
            value={textTopics}
            display={textTopics || "Off"}
            min={0}
            max={50}
            onChange={setTextTopics}
            hint="Off: each text column gives up to 200 word and word-pair weights. On: those weights are folded into this many topics (latent semantic analysis), which helps with long or varied text and few rows."
          />
          <SelectField label="Image columns" value={imageEncoder} onChange={(v) => setImageEncoder(v as "handmade" | "resnet18")}>
            <option value="handmade">Colour, edge and layout features (fast)</option>
            <option value="resnet18">ResNet-18 convolutional network (pretrained on ImageNet)</option>
          </SelectField>
          <SelectField label="Text columns" value={textEncoder} onChange={(v) => setTextEncoder(v as "tfidf" | "distilbert")}>
            <option value="tfidf">Word weights or topics (fast)</option>
            <option value="distilbert">DistilBERT transformer (pretrained; reads meaning, slower)</option>
          </SelectField>
          {usesEncoder && (
            <Range
              label="Fine-tuning epochs"
              value={encoderEpochs}
              display={encoderEpochs || "Off"}
              min={0}
              max={5}
              onChange={setEncoderEpochs}
              hint="Off: the network is used as trained on its original data. On: its last block is first trained on your target (up to 3,000 rows); usually better on unusual images or wording, and slower."
            />
          )}
        </div>
      </InspectorSection>

      <InspectorSection title="Fairness" tour="train-fairness">
        <SelectField
          label="Group column"
          value={groupColumn}
          onChange={setGroupColumn}
          hint={
            dateColumn
              ? "Not used for forecasts."
              : "The model page then shows test scores for each value of this column (for example region or age band): accuracy, how often each group is predicted positive, and the gaps between groups. It can be a column you left out of the inputs."
          }
        >
          <option value="">None</option>
          {columns.filter((c) => c.name !== selectedTarget).map((c) => (
            <option key={c.name} value={c.name}>{c.name}</option>
          ))}
        </SelectField>
      </InspectorSection>
    </>
  );

  /* ─────────────────────────── Stepper (in the header) ─────────────────────────── */
  const stepper = (
    <ol className="flex flex-wrap items-center gap-1" aria-label="Steps">
      {STEPS.map((s, i) => {
        const active = s.number === currentStep;
        const done = s.number < currentStep;
        const reachable = canReach(s.number);
        return (
          <li key={s.number} className="flex items-center gap-1">
            {i > 0 && <span className="h-px w-3 bg-separator" aria-hidden="true" />}
            <button
              type="button"
              onClick={() => goToStep(s.number)}
              disabled={!reachable}
              aria-current={active ? "step" : undefined}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full pl-1 pr-2.5 text-subhead font-medium transition-colors disabled:opacity-40",
                active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-fill hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
                  active ? "bg-primary text-primary-foreground" : done ? "bg-fill-strong text-foreground" : "bg-fill text-muted-foreground",
                )}
              >
                {done ? <Check className="h-3 w-3" aria-hidden="true" /> : s.number}
              </span>
              {s.label}
            </button>
          </li>
        );
      })}
    </ol>
  );

  const headerActions = trainedModelId ? (
    <Button size="sm" variant="primary" onClick={() => router.push(`/w/${slug}/studio/models/${trainedModelId}`)} data-tour="train-open-model">
      Open model
      <ArrowRight className="h-3.5 w-3.5" />
    </Button>
  ) : (
    <>
      {currentStep > 1 && (
        <Button size="sm" variant="ghost" onClick={() => goToStep(currentStep - 1)} disabled={training} data-tour="train-back">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back
        </Button>
      )}
      <Button
        size="sm"
        variant="primary"
        onClick={onContinue}
        disabled={continueDisabled}
        data-tour={currentStep === 4 ? "train-submit" : "train-continue"}
      >
        {currentStep === 4 ? (
          training ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Starting…
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              Train
            </>
          )
        ) : (
          <>
            Continue
            <ArrowRight className="h-3.5 w-3.5" />
          </>
        )}
      </Button>
    </>
  );

  const loadingRows = (
    <Group rows>
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="h-4 w-4 rounded-full" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="ml-auto h-4 w-16" />
        </div>
      ))}
    </Group>
  );

  return (
    <MainPane
      title={STEP_TITLES[currentStep]}
      meta={
        <>
          <span>Train a model · step {currentStep} of {STEPS.length}</span>
          {currentStep > 1 && dataset?.name && (
            <Link href={`/w/${slug}/studio/data/${activeDatasetId}`} className="truncate text-link hover:underline">
              {dataset.name}
            </Link>
          )}
          {currentStep > 2 && selectedTarget && <span className="truncate">predicts {selectedTarget}</span>}
        </>
      }
      back={{ href: `/w/${slug}/studio/models`, label: "Models" }}
      actions={headerActions}
      tabs={stepper}
      inspector={inspector}
      inspectorLabel="Configuration"
    >
      {/* Step 1: Dataset */}
      {currentStep === 1 && (
        <Section tour="train-datasets" title="Dataset" description="The model learns from one analysed dataset. Columns come from its profile.">
          {datasetsLoading ? (
            loadingRows
          ) : !datasets || datasets.data.length === 0 ? (
            <Group>
              <EmptyState
                icon={Database}
                title="No datasets yet"
                description="Upload a dataset first to start training a model."
                action={
                  <Button size="sm" variant="secondary" onClick={() => router.push(`/w/${slug}/studio/data/upload`)}>
                    Upload data
                  </Button>
                }
              />
            </Group>
          ) : (
            <Group>
              <div role="radiogroup" aria-label="Dataset" className="divide-y divide-separator">
                {datasets.data.map((d) => {
                  const selected = d.id === activeDatasetId;
                  const ready = d.status === "completed";
                  return (
                    <button
                      key={d.id}
                      type="button"
                      role="radio"
                      data-tour={`train-dataset-${d.id}`}
                      aria-checked={selected}
                      disabled={!ready}
                      onClick={() => pickDataset(d.id)}
                      className={cn(
                        "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors disabled:opacity-50",
                        selected ? "bg-primary/[0.07]" : "hover:bg-fill",
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-1",
                          selected ? "bg-primary ring-primary" : "ring-separator",
                        )}
                        aria-hidden="true"
                      >
                        {selected && <span className="h-1.5 w-1.5 rounded-full bg-primary-foreground" />}
                      </span>
                      <Table2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-callout text-foreground">{d.name}</span>
                        <span className="mt-px flex items-center gap-1.5 text-subhead text-muted-foreground">
                          <RowDot tone={statusTone(d.status)} />
                          <span className="capitalize">{ready ? "Ready" : d.status}</span>
                          {d.file_format && <span>· {d.file_format.toUpperCase()}</span>}
                        </span>
                      </span>
                      <span className="shrink-0 text-subhead tabular-nums text-muted-foreground">
                        {d.row_count != null ? `${d.row_count.toLocaleString()} rows` : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Group>
          )}
        </Section>
      )}

      {/* Step 2: Target selection */}
      {currentStep === 2 && (
        <Section
          tour="train-target"
          title="Column to predict"
          description="We work out whether it is a category, a number or a forecast."
          actions={
            <TextInput
              type="search"
              placeholder="Search columns"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search columns by name"
              className="h-8 w-56"
            />
          }
        >
          {!dataset ? (
            loadingRows
          ) : dataset.status !== "completed" ? (
            <Notice tone="info">This dataset is still being analysed. Its columns appear here when the analysis finishes.</Notice>
          ) : filteredColumns.length === 0 ? (
            <Group>
              <EmptyState title="No columns match" description="Try another search." />
            </Group>
          ) : (
            <Group>
              <Table>
                <thead>
                  <tr>
                    <Th className="w-8"><span className="sr-only">Selected</span></Th>
                    <Th>Column</Th>
                    <Th className="hidden @xl:table-cell">Type</Th>
                    <Th align="right">Missing</Th>
                    <Th align="right" className="hidden @xl:table-cell">Distinct</Th>
                    <Th className="hidden @3xl:table-cell">Typical values</Th>
                  </tr>
                </thead>
                <tbody role="radiogroup" aria-label="Select target column">
                  {filteredColumns.map((col) => {
                    const selected = selectedTarget === col.name;
                    return (
                      <tr
                        key={col.name}
                        role="radio"
                        data-tour={`train-col-${col.name}`}
                        aria-checked={selected}
                        tabIndex={0}
                        onClick={() => pickTarget(col.name)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            pickTarget(col.name);
                          }
                        }}
                        className={cn(
                          "cursor-pointer outline-none transition-colors focus-visible:bg-fill",
                          selected ? "bg-primary/[0.07]" : "hover:bg-fill",
                        )}
                      >
                        <Td>
                          <span
                            className={cn(
                              "flex h-4 w-4 items-center justify-center rounded-full ring-1",
                              selected ? "bg-primary ring-primary" : "ring-separator",
                            )}
                            aria-hidden="true"
                          >
                            {selected && <span className="h-1.5 w-1.5 rounded-full bg-primary-foreground" />}
                          </span>
                        </Td>
                        <Td>
                          <span className="block max-w-[16rem] truncate font-medium">{col.name}</span>
                          <span className="block text-subhead text-muted-foreground @xl:hidden">{KIND_LABEL[col.dtype] ?? col.dtype}</span>
                        </Td>
                        <Td className="hidden text-muted-foreground @xl:table-cell">{KIND_LABEL[col.dtype] ?? col.dtype}</Td>
                        <Td align="right" className={col.missingPct > 0 ? "text-warning" : "text-muted-foreground"}>
                          {col.missingPct > 0 ? `${col.missingPct}%` : "None"}
                        </Td>
                        <Td align="right" className="hidden text-muted-foreground @xl:table-cell">{col.uniqueCount}%</Td>
                        <Td className="hidden text-subhead text-muted-foreground @3xl:table-cell">
                          {col.categoricalBars?.length ? (
                            <span className="block max-w-[18rem] truncate">
                              {col.categoricalBars.slice(0, 3).map((b) => `${b.label} ${b.pct}%`).join(" · ")}
                            </span>
                          ) : col.mean !== undefined ? (
                            <span className="tabular-nums">
                              mean {col.mean.toLocaleString()}
                              {col.stdDev !== undefined && ` ± ${col.stdDev.toLocaleString()}`}
                            </span>
                          ) : (
                            "—"
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </Group>
          )}
        </Section>
      )}

      {/* Step 3: Inputs (column roles) */}
      {currentStep === 3 && (
        <>
          {(targetAnalysis?.warnings ?? []).length > 0 && (
            <div className="space-y-2" data-tour="train-leaks">
              {targetAnalysis!.warnings!.map((w) => (
                <Notice key={w} tone="warning" title="Possible leak">{w}</Notice>
              ))}
            </div>
          )}
          <Section
            tour="train-inputs"
            title="Inputs"
            description={`${selectedFeatures.length} of ${featureColumns.length} columns selected. Identifiers and empty columns are left out by training.`}
            actions={
              <>
                <Button size="sm" variant="secondary" onClick={() => setExcludedFeatures(new Set())}>
                  Select all
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setExcludedFeatures(new Set(featureColumns.map((c) => c.name)))}>
                  Select none
                </Button>
              </>
            }
          >
            <Group>
              <Table>
                <thead>
                  <tr>
                    <Th className="w-8"><span className="sr-only">Use</span></Th>
                    <Th>Column</Th>
                    <Th className="hidden @xl:table-cell">Role</Th>
                    <Th align="right" className="hidden @xl:table-cell">Missing</Th>
                    <Th className="w-[30%]">Link to {selectedTarget}</Th>
                  </tr>
                </thead>
                <tbody>
                  {featureColumns.map((col) => {
                    const excluded = excludedFeatures.has(col.name);
                    const reason = leftOut[col.name];
                    const role = reason
                      ? `Left out: ${LEFT_OUT_LABEL[reason] ?? reason}`
                      : textColumns.has(col.name)
                        ? "Free text"
                        : kindByColumn.get(col.name) === "date"
                          ? "Date"
                          : KIND_LABEL[col.dtype] ?? col.dtype;
                    return (
                      <tr
                        key={col.name}
                        data-tour={`train-input-${col.name}`}
                        onClick={() => toggleFeature(col.name)}
                        className={cn("cursor-pointer transition-colors hover:bg-fill", excluded && "text-muted-foreground")}
                      >
                        <Td>
                          <input
                            type="checkbox"
                            checked={!excluded}
                            onChange={() => toggleFeature(col.name)}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Use ${col.name}`}
                            className="h-4 w-4 accent-[hsl(var(--primary))]"
                          />
                        </Td>
                        <Td className={cn(excluded && "text-muted-foreground")}>
                          <span className="block max-w-[16rem] truncate font-medium">{col.name}</span>
                          <span className="block text-subhead text-muted-foreground @xl:hidden">{role}</span>
                        </Td>
                        <Td className="hidden @xl:table-cell">
                          {reason ? <Tag tone="warning">{role}</Tag> : <span className="text-muted-foreground">{role}</span>}
                        </Td>
                        <Td align="right" className="hidden text-muted-foreground @xl:table-cell">
                          {col.missingPct > 0 ? `${col.missingPct}%` : "None"}
                        </Td>
                        <Td>
                          {col.correlation != null ? (
                            <span className="flex items-center gap-2" title={col.measure}>
                              <InlineBar value={col.correlation} className="w-16 @xl:w-24" tone={excluded ? "muted" : "primary"} />
                              <span className="text-subhead tabular-nums text-muted-foreground">{col.correlation.toFixed(2)}</span>
                            </span>
                          ) : (
                            <span className="text-subhead text-muted-foreground">{targetAnalysisLoading ? "Measuring…" : "—"}</span>
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </Group>
          </Section>
        </>
      )}

      {/* Step 4: Review & train */}
      {currentStep === 4 && (
        <>
          <Section title="Name" tour="train-name">
            <Field label="Model name" htmlFor={nameId}>
              <TextInput
                id={nameId}
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder={`${dataset?.name ?? "dataset"}_model`}
                className="max-w-md"
              />
            </Field>
          </Section>

          <Section title="Plan" tour="train-plan" description="Change the method, test rows and options under Configuration.">
            {!useAutoML && task && selectedInfo && !selectedInfo.tasks.includes(task) && (
              <Notice tone="warning">{selectedInfo.label} can&apos;t do {task}; training will refuse it. Pick another algorithm under Configuration.</Notice>
            )}
            <Group rows>
              {[
                ["Data", dataset?.name ?? "—"],
                ["Predicts", selectedTarget],
                ["Strategy", strategy],
                ["Method", useAutoML ? `AutoML, up to ${fmtSeconds(timeBudget)}` : `${selectedInfo?.label ?? selectedAlgorithm}${!useAutoML && tune && canTune ? `, tuned (${tuningTrials} tries)` : ""}`],
                ["Test rows", `${Math.round(testSplit * 100)}%`],
                ["Scored by", primaryMetric],
                ...(dateColumn ? [["Forecast", `${dateColumn}${seriesColumn ? ` · series ${seriesColumn}` : ""}${knownColumns.length ? ` · ${knownColumns.length} known ahead` : ""}`]] : []),
                ...(groupColumn && !dateColumn ? [["Fairness by", groupColumn]] : []),
                ...(textTopics > 0 ? [["Text topics", String(textTopics)]] : []),
                ...(usesEncoder
                  ? [["Networks", [imageEncoder !== "handmade" && "ResNet-18", textEncoder !== "tfidf" && "DistilBERT"].filter(Boolean).join(" + ") + (encoderEpochs > 0 ? `, fine-tuned ${encoderEpochs} epoch${encoderEpochs === 1 ? "" : "s"}` : "")]]
                  : []),
              ].map(([label, value]) => (
                <div key={label} className="flex items-baseline gap-4 px-4 py-2.5">
                  <span className="w-28 shrink-0 text-subhead text-muted-foreground">{label}</span>
                  <span className="min-w-0 flex-1 break-words text-callout text-foreground">{value}</span>
                </div>
              ))}
            </Group>
          </Section>

          <Section title={`Inputs · ${selectedFeatures.length}`} tour="train-review-inputs">
            <div className="flex flex-wrap gap-1.5">
              {selectedFeatures.map((f) => (
                <span key={f.name} className="inline-flex h-6 items-center rounded-full bg-fill px-2.5 font-mono text-subhead text-foreground">
                  {f.name}
                </span>
              ))}
            </div>
          </Section>

          {trainedModelId && (
            <Section title="Training" tour="train-progress">
              <Group padded className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-callout font-medium text-foreground">
                    <span className={cn("h-2 w-2 rounded-full", sseConnected ? "bg-success animate-pulse" : "bg-warning")} aria-hidden="true" />
                    {sseConnected ? "Training in progress…" : "Reconnecting…"}
                  </span>
                  <span className="text-callout font-semibold tabular-nums">{progress?.progress ?? 0}%</span>
                </div>
                <InlineBar value={(progress?.progress ?? 0) / 100} className="h-2" />
                {progress?.message && <p className="text-callout text-muted-foreground">{progress.message}</p>}
                {progress?.step && <p className="text-subhead text-muted-foreground">Step: {progress.step}</p>}
                {sseError && <p className="text-callout text-destructive">Error: {sseError}</p>}
              </Group>
              <p className="text-subhead text-muted-foreground">Training runs in the background; you can leave this page.</p>
            </Section>
          )}
        </>
      )}
    </MainPane>
  );
}
