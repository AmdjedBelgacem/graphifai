"use client";

import { useParams, useRouter } from "next/navigation";
import { useState, useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { attachFile } from "@/lib/uploads";
import { Button } from "@/components/ui/button";
import { Upload, File, X, Loader2, FlaskConical } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { MainPane, Section, Group, GroupRow, Field, NativeSelect } from "@/components/workbench";

const STEPS: [string, string][] = [
  ["Score", "Every row goes through the model's saved pipeline, the same one realtime predictions use."],
  ["Explain", "The result shows the prediction distribution and the columns that weigh most."],
  ["Download", "Export the rows with their prediction and confidence as a CSV."],
];

export default function NewPredictionPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const slug = params.workspaceSlug as string;
  const base = `/w/${slug}/studio/predictions`;
  const [files, setFiles] = useState<File[]>([]);
  const [modelId, setModelId] = useState("");
  const [isUploading, setIsUploading] = useState(false);

  const { data: models } = useQuery({
    queryKey: ["deployed-models", slug],
    queryFn: () =>
      apiClient.get<{ data: any[] }>(`/workspaces/${slug}/models`),
  });

  const onDrop = useCallback((acceptedFiles: File[]) => {
    setFiles((prev) => [...prev, ...acceptedFiles]);
  }, []);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    noClick: true,
    accept: {
      "text/csv": [".csv"],
      "application/x-parquet": [".parquet"],
      "application/json": [".json"],
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
    },
  });

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  const totalSize = files.reduce((sum, f) => sum + f.size, 0);

  async function handlePredict() {
    if (files.length === 0 || !modelId) {
      toast.error("Select a model and upload data");
      return;
    }
    setIsUploading(true);
    const formData = new FormData();
    formData.append("model_id", modelId);
    formData.append("name", `Batch - ${files[0].name}${files.length > 1 ? ` (+${files.length - 1} more)` : ""}`);

    try {
      for (const f of files) await attachFile(formData, slug, f, { file: "files", key: "upload_keys" });
      const res = await apiClient.upload<any>(
        `/workspaces/${slug}/predictions/batch`,
        formData
      );
      toast.success(`Batch prediction started! ${files.length} file(s) queued.`);
      queryClient.invalidateQueries({ queryKey: ["predictions", slug] });
      router.push(`${base}/${res.id}`);
    } catch (err: any) {
      toast.error(err.message || "Prediction failed");
    } finally {
      setIsUploading(false);
    }
  }

  const choices = (models?.data ?? []).filter((m: any) => m.is_deployed || m.status === "completed");

  return (
    <MainPane
      title="New batch prediction"
      meta="Score a CSV, Parquet, Excel or JSON file with a trained model"
      back={{ href: base, label: "Predictions" }}
      actions={
        <Button size="sm" variant="primary" data-tour="batch-submit" onClick={handlePredict} disabled={files.length === 0 || !modelId || isUploading}>
          {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
          {isUploading
            ? "Running…"
            : `Run predictions${files.length > 0 ? ` (${files.length} file${files.length > 1 ? "s" : ""})` : ""}`}
        </Button>
      }
    >
      <div className="grid gap-8 @3xl:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="space-y-8">
          <Section title="Model">
            <Field tour="batch-model" label="Model" htmlFor="batch-model" hint="Deployed and completed models can score files.">
              <NativeSelect id="batch-model" value={modelId} onChange={(e) => setModelId(e.target.value)}>
                <option value="">Choose a model</option>
                {choices.map((m: any) => (
                  <option key={m.id} value={m.id}>
                    {m.name} v{m.version} ({m.algorithm})
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </Section>

          <Section
            tour="batch-files"
            title="Files"
            description="Multiple files are scored as one batch."
            actions={
              files.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setFiles([])}>
                  Clear all
                </Button>
              )
            }
          >
            <div
              {...getRootProps()}
              className={cn(
                "flex flex-col items-center justify-center gap-3 rounded-[12px] border border-dashed px-6 py-10 text-center transition-colors",
                isDragActive ? "border-primary bg-primary/[0.06]" : "border-separator bg-background/50"
              )}
              aria-label="Drop files here"
            >
              <input {...getInputProps()} />
              <Upload className="h-8 w-8 text-muted-foreground/70" strokeWidth={1.5} aria-hidden="true" />
              <div>
                <p className="text-callout font-medium text-foreground">Drop files here</p>
                <p className="mt-0.5 text-subhead text-muted-foreground">CSV, Parquet, Excel or JSON</p>
              </div>
              <Button size="sm" variant="secondary" onClick={open}>
                Choose files…
              </Button>
            </div>

            {files.length > 0 && (
              <>
                <Group rows tour="batch-file-list">
                  {files.map((f, i) => (
                    <GroupRow
                      key={i}
                      leading={<File className="h-4 w-4" />}
                      title={f.name}
                      subtitle={`${(f.size / 1024 / 1024).toFixed(2)} MB`}
                      trailing={
                        <Button variant="ghost" size="sm" onClick={() => removeFile(i)} aria-label={`Remove ${f.name}`}>
                          <X className="h-4 w-4" />
                        </Button>
                      }
                    />
                  ))}
                </Group>
                <p className="text-subhead tabular-nums text-muted-foreground">
                  {files.length} file(s) · {(totalSize / 1024 / 1024).toFixed(2)} MB total
                </p>
              </>
            )}
          </Section>
        </div>

        <Section title="What happens next" tour="batch-next">
          <ol className="space-y-4">
            {STEPS.map(([t, b], i) => (
              <li key={t} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-fill-strong text-subhead font-semibold text-foreground">
                  {i + 1}
                </span>
                <span>
                  <span className="block text-callout font-medium text-foreground">{t}</span>
                  <span className="block text-subhead text-muted-foreground">{b}</span>
                </span>
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </MainPane>
  );
}
