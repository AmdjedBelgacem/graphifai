"use client";

import { useParams } from "next/navigation";
import { useState, useCallback, useEffect, useMemo, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lightbulb, Loader2, RotateCcw, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { WhatIfSlider } from "@/components/dashboard/WhatIfSlider";
import { WhatIfButtonGroup } from "@/components/dashboard/WhatIfButtonGroup";
import { ModelOutput, formatPrediction } from "@/components/dashboard/ModelOutputCard";
import { SHAPContributions } from "@/components/dashboard/SHAPContributionsCard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  MainPane,
  InspectorSection,
  Section,
  Group,
  Notice,
  EmptyState,
  NativeSelect,
  TextArea,
  TextInput,
} from "@/components/workbench";

interface ModelDetail {
  id: string;
  name: string;
  task: string;
  algorithm: string;
  status: string;
  feature_columns: string[];
  target_column: string;
  training_dataset_id: string;
  date_column?: string | null;
  hyperparameters?: { column_roles?: { text?: string[]; high_cardinality?: string[] } } | null;
  evaluation?: { plots?: { forecast?: { future?: { dates: string[] } } } } | null;
  shap_values: {
    global: Record<string, number>;
    samples: Array<{ features: Record<string, unknown>; values: Record<string, number> }>;
  } | null;
}

interface ColumnMeta {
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
}

interface DatasetDetail {
  columns_meta: ColumnMeta[];
  row_count: number;
}

interface PredictionResult {
  prediction: number | string;
  label?: string;
  confidence: number | null;
  probabilities?: Record<string, number> | null;
  interval?: { lower: number; upper: number; level: number } | null;
  shap_explanation: {
    base_value: number;
    contributions: Record<string, number>;
  } | null;
}

type FeatureDef = {
  name: string;
  label: string;
  type: "slider" | "select" | "toggle" | "button_group" | "text" | "combo";
  dtype: string;
  min?: number;
  max?: number;
  default: number | string | boolean;
  options?: string[];
  prefix?: string;
  step?: number;
};

function optionsOf(meta: ColumnMeta | undefined): string[] {
  if (!meta?.top_values) return [];
  return Array.isArray(meta.top_values) ? meta.top_values.map((tv) => tv.value) : Object.keys(meta.top_values);
}

function buildFeatureDefs(
  featureColumns: string[],
  columnsMeta: ColumnMeta[],
  roles?: { text?: string[]; high_cardinality?: string[] },
): FeatureDef[] {
  return featureColumns.map((colName) => {
    const meta = columnsMeta.find((c) => c.name === colName);
    const label = colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    // Free text is typed; many-valued categories are typed with suggestions
    // (any value works: unseen ones get the average effect).
    if (roles?.text?.includes(colName)) {
      return { name: colName, label, type: "text" as const, dtype: "text", default: "" };
    }
    if (roles?.high_cardinality?.includes(colName)) {
      const options = optionsOf(meta);
      return { name: colName, label, type: "combo" as const, dtype: "category", default: options[0] ?? "", options };
    }
    if (!meta) {
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "select" as const,
        dtype: "unknown",
        default: "",
        options: [],
      };
    }

    const dtype = meta.dtype || "object";
    const isNumeric = dtype.includes("int") || dtype.includes("float");
    const isBool = dtype === "bool" || (meta.unique_count === 2 && !isNumeric);
    const isLowCardinality = meta.unique_count <= 10 && meta.unique_count > 2;

    if (isBool) {
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "toggle" as const,
        dtype,
        default: false,
      };
    }

    if (isNumeric) {
      const min = meta.min ?? 0;
      const max = meta.max ?? 100;
      const mean = meta.mean ?? (min + max) / 2;
      const step = max - min > 100 ? 1 : max - min > 10 ? 0.1 : 0.01;
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "slider" as const,
        dtype,
        min,
        max,
        default: Math.round(mean * 100) / 100,
        step,
      };
    }

    if (meta.top_values) {
      let options: string[];
      if (Array.isArray(meta.top_values)) {
        options = meta.top_values.map((tv) => tv.value);
      } else if (typeof meta.top_values === "object") {
        options = Object.keys(meta.top_values);
      } else {
        options = [];
      }

      if (options.length <= 6) {
        return {
          name: colName,
          label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          type: "button_group" as const,
          dtype,
          default: options[0] || "",
          options,
        };
      }
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "select" as const,
        dtype,
        default: options[0] || "",
        options,
      };
    }

    if (isLowCardinality) {
      return {
        name: colName,
        label: colName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "select" as const,
        dtype,
        default: "",
        options: [],
      };
    }

    return { name: colName, label, type: "combo" as const, dtype, default: "", options: [] };
  });
}

/** A labelled free-text / typed-value input (ids unique per mount). */
function TypedInput({ f, value, onChange }: { f: FeatureDef; value: string; onChange: (v: string) => void }) {
  const id = useId();
  const listId = `${id}-values`;
  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={id} className="block text-callout font-medium text-foreground">{f.label}</label>
      {f.type === "text" ? (
        <TextArea
          id={id}
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type text; it is read as word features"
        />
      ) : f.type === "select" && f.options && f.options.length > 0 ? (
        <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {f.options.map((opt) => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </NativeSelect>
      ) : (
        <>
          <TextInput
            id={id}
            list={f.options?.length ? listId : undefined}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Type a value"
          />
          {!!f.options?.length && (
            <datalist id={listId}>
              {f.options.map((opt) => <option key={opt} value={opt} />)}
            </datalist>
          )}
        </>
      )}
    </div>
  );
}

export default function WhatIfAnalyzerPage() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const modelId = params.modelId as string;

  const [features, setFeatures] = useState<Record<string, unknown>>({});
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const [isComputing, setIsComputing] = useState(false);
  const [defaultsLoaded, setDefaultsLoaded] = useState(false);

  const { data: model, isLoading: modelLoading } = useQuery({
    queryKey: ["model", modelId],
    queryFn: () => apiClient.get<ModelDetail>(`/workspaces/${slug}/models/${modelId}`),
  });

  const { data: dataset, isLoading: datasetLoading } = useQuery({
    queryKey: ["dataset", model?.training_dataset_id],
    queryFn: () => apiClient.get<DatasetDetail>(`/workspaces/${slug}/datasets/${model!.training_dataset_id}`),
    enabled: !!model?.training_dataset_id,
  });

  const featureDefs = useMemo(() => {
    if (!model || !dataset) return [];
    const defs = buildFeatureDefs(model.feature_columns || [], dataset.columns_meta || [], model.hyperparameters?.column_roles);
    // A forecasting model takes only a date: offer the dates it can forecast.
    const future = model.evaluation?.plots?.forecast?.future?.dates ?? [];
    if (!model.date_column || future.length === 0) return defs;
    const options = future.map((d) => (d.endsWith("T00:00:00") ? d.slice(0, 10) : d));
    return defs.map((f) => f.name !== model.date_column ? f : {
      ...f,
      label: "Forecast date",
      type: options.length <= 6 ? ("button_group" as const) : ("select" as const),
      default: options[0],
      options,
    });
  }, [model, dataset]);

  useEffect(() => {
    if (featureDefs.length > 0 && !defaultsLoaded) {
      const defaults: Record<string, unknown> = {};
      featureDefs.forEach((f) => {
        defaults[f.name] = f.default;
      });
      setFeatures(defaults);
      setDefaultsLoaded(true);
    }
  }, [featureDefs, defaultsLoaded]);

  const computePrediction = useCallback(async (currentFeatures: Record<string, unknown>) => {
    setIsComputing(true);
    try {
      const result = await apiClient.post<PredictionResult>(
        `/workspaces/${slug}/predictions/whatif`,
        {
          body: {
            model_id: modelId,
            features: currentFeatures,
          },
        },
      );
      setPrediction(result);
    } catch {
      setPrediction(null);
    } finally {
      setIsComputing(false);
    }
  }, [slug, modelId]);

  useEffect(() => {
    if (Object.keys(features).length === 0) return;
    const timer = setTimeout(() => computePrediction(features), 500);
    return () => clearTimeout(timer);
  }, [features, computePrediction]);

  const updateFeature = (name: string, value: unknown) => {
    setFeatures((prev) => ({ ...prev, [name]: value }));
  };

  const resetDefaults = () => {
    const defaults: Record<string, unknown> = {};
    featureDefs.forEach((f) => {
      defaults[f.name] = f.default;
    });
    setFeatures(defaults);
    toast.info("Reset to default values");
  };

  const shapContributions = useMemo(() => {
    if (prediction?.shap_explanation?.contributions) {
      return Object.entries(prediction.shap_explanation.contributions)
        .map(([feature, value]) => ({ feature, value }))
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    }
    if (model?.shap_values?.global) {
      return Object.entries(model.shap_values.global)
        .map(([feature, value]) => ({ feature, value }))
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    }
    return [];
  }, [prediction, model]);
  const contributionsArePerPrediction = !!prediction?.shap_explanation?.contributions;

  const isClassification = model?.task === "classification";
  const predictionLabel = prediction?.label;
  const currentPrediction = typeof prediction?.prediction === "number"
    ? prediction.prediction
    : Number(prediction?.prediction) || 0;
  const currentConfidence = prediction?.confidence;

  const insightMessage = useMemo(() => {
    if (shapContributions.length === 0) return "Adjust features to see insights.";
    const top = shapContributions[0];
    // The model's global values are mean |SHAP| (no direction): only a per-prediction value has a sign.
    if (!prediction?.shap_explanation?.contributions) {
      return `"${top.feature}" has the strongest influence overall — it moves predictions by ${Math.abs(top.value).toFixed(3)} on average.`;
    }
    const direction = top.value > 0 ? "increases" : "decreases";
    return `"${top.feature}" has the strongest influence — it ${direction} the prediction by ${Math.abs(top.value).toFixed(3)}.`;
  }, [shapContributions, prediction]);

  const isLoading = modelLoading || datasetLoading;

  // Inputs grouped by kind, each kind one Section (order inside a kind = the model's column order).
  const groups = useMemo(() => {
    const date = featureDefs.filter((f) => model?.date_column && f.name === model.date_column);
    const rest = featureDefs.filter((f) => !date.includes(f));
    return [
      { key: "date", title: "Forecast date", description: "The dates this model can forecast.", items: date },
      { key: "numbers", title: "Numbers", description: "Ranges are the lowest and highest values in the training data.", items: rest.filter((f) => f.type === "slider") },
      { key: "choices", title: "Categories", description: undefined, items: rest.filter((f) => f.type === "button_group" || f.type === "select" || f.type === "combo" || f.type === "toggle") },
      { key: "text", title: "Text", description: "Typed text is read as word features, as in training.", items: rest.filter((f) => f.type === "text") },
    ].filter((g) => g.items.length > 0);
  }, [featureDefs, model]);

  const renderInput = (f: FeatureDef) => {
    if (f.type === "slider") {
      return (
        <WhatIfSlider
          key={f.name}
          label={f.label}
          value={Number(features[f.name] ?? f.default)}
          min={f.min!}
          max={f.max!}
          step={f.step}
          onChange={(v) => updateFeature(f.name, v)}
        />
      );
    }
    if (f.type === "button_group" && f.options) {
      return (
        <WhatIfButtonGroup
          key={f.name}
          label={f.label}
          options={f.options}
          value={String(features[f.name] ?? f.default)}
          onChange={(v) => updateFeature(f.name, v)}
        />
      );
    }
    if (f.type === "toggle") {
      return (
        <label key={f.name} className="flex min-h-9 items-center justify-between gap-3">
          <span className="text-callout font-medium text-foreground">{f.label}</span>
          <Switch
            checked={Boolean(features[f.name] ?? f.default)}
            onCheckedChange={(v) => updateFeature(f.name, v)}
            aria-label={`Toggle ${f.label}`}
          />
        </label>
      );
    }
    if (f.type === "select" || f.type === "text" || f.type === "combo") {
      return (
        <TypedInput
          key={f.name}
          f={f}
          value={String(features[f.name] ?? f.default)}
          onChange={(v) => updateFeature(f.name, v)}
        />
      );
    }
    return null;
  };

  // A compact live readout in the header, so the result shows at every width
  // (the inspector is a slide-over below 1440 px).
  // The last value stays while a new one is computed (no flicker on every slider move).
  const liveReadout = prediction ? (
    <span className="flex items-center gap-1.5 text-foreground" data-tour="whatif-readout">
      <span>
        Prediction{" "}
        <span className="font-semibold tabular-nums text-primary">
          {isClassification ? predictionLabel || "—" : formatPrediction(currentPrediction)}
        </span>
        {currentConfidence != null && <span className="text-muted-foreground tabular-nums"> · {Math.round(currentConfidence * 100)}% confident</span>}
      </span>
      {isComputing && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Computing prediction" />}
    </span>
  ) : isComputing ? (
    <span className="flex items-center gap-1.5">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      Computing…
    </span>
  ) : null;

  const inspector = (
    <>
      <InspectorSection
        title="Prediction"
        tour="whatif-prediction"
        action={isComputing ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Computing prediction" /> : undefined}
      >
        {prediction ? (
          <ModelOutput
            prediction={currentPrediction}
            confidence={currentConfidence}
            interval={prediction?.interval}
            task={model?.task}
            label={predictionLabel}
            targetColumn={model?.target_column}
          />
        ) : (
          <p className="text-subhead text-muted-foreground">
            {isComputing ? "Computing prediction…" : "Adjust features to see the model output."}
          </p>
        )}
      </InspectorSection>
      {shapContributions.length > 0 && (
        <InspectorSection tour="whatif-why" title={contributionsArePerPrediction ? "Why this prediction" : "What matters overall"}>
          <SHAPContributions contributions={shapContributions} signed={contributionsArePerPrediction} />
          {!contributionsArePerPrediction && (
            <p className="mt-3 text-subhead text-muted-foreground">
              Average SHAP values from training; this prediction has no explanation of its own.
            </p>
          )}
        </InspectorSection>
      )}
      <InspectorSection tour="whatif-insight">
        <Notice tone="info" icon={Lightbulb}>{insightMessage}</Notice>
      </InspectorSection>
    </>
  );

  return (
    <MainPane
      title="What-If"
      meta={
        <>
          <span>{model ? `${model.name} · predicts ${model.target_column}` : "Adjust inputs to see how the prediction changes."}</span>
          {liveReadout}
        </>
      }
      back={{ href: `/w/${slug}/studio/models/${modelId}`, label: model?.name ?? "Model" }}
      backAlways
      actions={
        <Button size="sm" variant="secondary" data-tour="whatif-reset" onClick={resetDefaults} disabled={isLoading}>
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </Button>
      }
      inspector={inspector}
      inspectorLabel="Prediction"
    >
      {isLoading ? (
        <Section title="Inputs">
          <Group padded className="space-y-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-2 w-full" />
              </div>
            ))}
          </Group>
        </Section>
      ) : featureDefs.length === 0 ? (
        <EmptyState icon={SlidersHorizontal} title="No inputs" description="No features found for this model." />
      ) : (
        groups.map((g) => (
          <Section
            key={g.key}
            tour={`whatif-${g.key}`}
            title={`${g.title} · ${g.items.length}`}
            description={g.description}
          >
            <Group padded>
              <div className="grid gap-x-8 gap-y-6 @2xl:grid-cols-2">
                {g.items.map(renderInput)}
              </div>
            </Group>
          </Section>
        ))
      )}
    </MainPane>
  );
}
