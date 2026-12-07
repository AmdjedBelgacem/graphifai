"use client";

import { useParams, useRouter } from "next/navigation";
import { useState, useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Upload, File, X, Loader2, FlaskConical } from "lucide-react";
import { toast } from "sonner";

export default function NewPredictionPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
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

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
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
    files.forEach((f) => formData.append("files", f));
    formData.append("model_id", modelId);
    formData.append("name", `Batch - ${files[0].name}${files.length > 1 ? ` (+${files.length - 1} more)` : ""}`);

    try {
      const res = await apiClient.upload<any>(
        `/workspaces/${slug}/predictions/batch`,
        formData
      );
      toast.success(`Batch prediction started! ${files.length} file(s) queued.`);
      router.push(`/w/${slug}/studio/predictions/${res.id}`);
    } catch (err: any) {
      toast.error(err.message || "Prediction failed");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Batch Prediction
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload data for batch inference using a trained model
        </p>
      </div>

      {/* Model Selector */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-foreground">
          Select Model
        </label>
        <select
          className="flex h-10 w-full rounded-xl border bg-background px-3 py-2 text-sm transition-smooth focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
          value={modelId}
          onChange={(e) => setModelId(e.target.value)}
        >
          <option value="">Choose a model</option>
          {models?.data
            ?.filter((m: any) => m.is_deployed || m.status === "completed")
            .map((m: any) => (
              <option key={m.id} value={m.id}>
                {m.name} v{m.version} ({m.algorithm})
              </option>
            ))}
        </select>
      </div>

      {/* File Upload */}
      <Card>
        <CardContent className="p-6">
          <div
            {...getRootProps()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-12 transition-smooth ${
              isDragActive
                ? "border-foreground/40 bg-foreground/5"
                : "border-border hover:border-foreground/20"
            }`}
          >
            <input {...getInputProps()} />
            {files.length > 0 ? (
              <div className="w-full space-y-2">
                {files.map((f, i) => (
                  <div key={i} className="flex items-center gap-3 rounded-lg bg-muted/50 px-3 py-2">
                    <div className="h-8 w-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
                      <File className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground truncate">{f.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {(f.size / 1024 / 1024).toFixed(2)} MB
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFile(i);
                      }}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
                  <span>{files.length} file(s) — {(totalSize / 1024 / 1024).toFixed(2)} MB total</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setFiles([]);
                    }}
                    className="text-destructive hover:underline"
                  >
                    Clear all
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center mb-4">
                  <Upload className="h-6 w-6 text-muted-foreground" />
                </div>
                <p className="text-sm font-medium text-foreground">
                  Upload data for prediction
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  CSV, Parquet, Excel, or JSON — multiple files supported
                </p>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Submit Button */}
      <Button
        onClick={handlePredict}
        className="w-full"
        disabled={files.length === 0 || !modelId || isUploading}
      >
        {isUploading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Running Predictions...
          </>
        ) : (
          <>
            <FlaskConical className="mr-2 h-4 w-4" />
            Run Predictions{files.length > 0 ? ` (${files.length} file${files.length > 1 ? "s" : ""})` : ""}
          </>
        )}
      </Button>
    </div>
  );
}
