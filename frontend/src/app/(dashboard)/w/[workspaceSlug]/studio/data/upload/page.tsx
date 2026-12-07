"use client";

import { useParams, useRouter } from "next/navigation";
import { useState, useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { IngestionSettings } from "@/components/dashboard/IngestionSettings";
import { WorkspaceStorage } from "@/components/dashboard/WorkspaceStorage";
import { RecentIngestions, type IngestionRow } from "@/components/dashboard/RecentIngestions";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, formatBytes } from "@/lib/utils";
import {
  Upload,
  FileText,
  Cloud,
  ShieldCheck,
  Scan,
  Loader2,
  X,
} from "lucide-react";
import { toast } from "sonner";

interface WorkspaceData {
  name: string;
  dataset_count: number;
  model_count: number;
  data_processed_bytes: number;
}

interface Model {
  id: string;
  name: string;
  status: string;
}

interface Dataset {
  id: string;
  name: string;
  original_filename: string;
  file_format: string;
  file_size_bytes: number;
  status: string;
  created_at: string;
}

function getFormatFromName(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "csv") return "csv";
  if (ext === "json") return "json";
  if (ext === "parquet") return "parquet";
  if (ext === "avro") return "avro";
  return "csv";
}

function mapStatus(s: string): IngestionRow["status"] {
  if (s === "completed") return "completed";
  if (s === "running" || s === "pending") return "processing";
  return "failed";
}

export default function UploadDatasetPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [isUploading, setIsUploading] = useState(false);

  const { data: workspace } = useQuery({
    queryKey: ["workspace", slug],
    queryFn: () => apiClient.get<WorkspaceData>("/workspaces/" + slug),
  });

  const { data: modelsData } = useQuery({
    queryKey: ["models", slug],
    queryFn: () => apiClient.get<{ data: Model[] }>("/workspaces/" + slug + "/models"),
  });

  const { data: datasetsData, isLoading: datasetsLoading } = useQuery({
    queryKey: ["datasets", slug],
    queryFn: () => apiClient.get<{ data: Dataset[] }>("/workspaces/" + slug + "/datasets"),
  });

  const models = modelsData?.data ?? [];
  const datasets = datasetsData?.data ?? [];

  const recentIngestions: IngestionRow[] = datasets.slice(0, 3).map((d) => ({
    id: d.id,
    filename: d.original_filename || d.name,
    status: mapStatus(d.status),
    sizeBytes: d.file_size_bytes ?? 0,
    timestamp: d.created_at,
    format: (getFormatFromName(d.original_filename || d.name) as IngestionRow["format"]) || "csv",
  }));

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length > 0) {
      setFile(acceptedFiles[0]);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    maxFiles: 1,
    maxSize: 2.5 * 1024 * 1024 * 1024,
    accept: {
      "text/csv": [".csv"],
      "text/plain": [".csv"],
      "application/json": [".json"],
      "application/x-parquet": [".parquet"],
      "application/x-avro": [".avro"],
    },
  });

  async function handleUpload() {
    if (!file) {
      toast.error("Please select a file to upload");
      return;
    }
    setIsUploading(true);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("name", file.name.replace(/\.[^/.]+$/, ""));
    if (description.trim()) {
      formData.append("description", description.trim());
    }

    try {
      await apiClient.upload(`/workspaces/${slug}/datasets/upload`, formData);
      toast.success("Dataset uploaded! Analysis pipeline starting.");
      router.push(`/w/${slug}/studio/data`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <>
      <div className="dashboard-content space-y-6">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Ingest New Dataset
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Upload raw data files for processing, validation, and feature engineering.
            </p>
          </div>
          <button className="flex items-center gap-2 rounded-xl border bg-background px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Cloud className="h-4 w-4" aria-hidden="true" />
            Import from Cloud
          </button>
        </div>

        <div className="upload-layout-grid">
          <div className="space-y-6">
            <div
              {...getRootProps()}
              className={cn(
                "relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-12 text-center transition-smooth cursor-pointer",
                isDragActive
                  ? "border-foreground/40 bg-foreground/5 scale-[1.01]"
                  : "border-border hover:border-foreground/20 hover:bg-muted/30"
              )}
              role="button"
              aria-label="Drop zone for file upload"
              tabIndex={0}
            >
              <input {...getInputProps()} />

              {file ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center">
                    <FileText className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{file.name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {formatBytes(file.size)}
                    </p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setFile(null);
                    }}
                    className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    aria-label="Remove file"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>
              ) : (
                <>
                  <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center mb-4">
                    <Upload className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-foreground mb-1">
                    Drag and drop files here
                  </p>
                  <p className="text-xs text-muted-foreground max-w-sm mb-6">
                    Support for .csv, .json, .parquet, and .avro formats. Maximum file size: 2.5 GB.
                  </p>
                  <div className="flex items-center gap-3">
                    <Button {...getRootProps()}>
                      Select Files
                    </Button>
                    <Button
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation();
                        toast.info("API upload endpoint: POST /workspaces/" + slug + "/datasets/upload");
                      }}
                    >
                      API Upload
                    </Button>
                  </div>
                </>
              )}

              {!file && (
                <div className="flex items-center gap-6 mt-8 text-xs text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Secure SSL</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Scan className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Automatic Schema Mapping</span>
                  </div>
                </div>
              )}
            </div>

            {/* Description field */}
            <Card>
              <CardContent className="p-5">
                <label className="text-sm font-medium text-foreground block mb-2">
                  Description
                  <span className="text-muted-foreground font-normal ml-1">(optional)</span>
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Provide context for this dataset — purpose, source, expected use cases, known issues..."
                  rows={3}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-smooth focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background resize-none"
                />
                <p className="text-xs text-muted-foreground mt-1.5">
                  This description helps your team understand the dataset and improves AI-generated insights.
                </p>
              </CardContent>
            </Card>

            {/* Upload button */}
            {file && (
              <Button
                onClick={handleUpload}
                disabled={isUploading}
                className="w-full"
                size="lg"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="mr-2 h-4 w-4" />
                    Upload Dataset
                  </>
                )}
              </Button>
            )}

            {datasetsLoading ? (
              <Card>
                <CardContent className="p-5 space-y-3">
                  <Skeleton className="h-4 w-32" />
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-4">
                      <Skeleton className="h-5 w-5 rounded-lg" />
                      <Skeleton className="h-3 flex-1" />
                      <Skeleton className="h-5 w-20 rounded-full" />
                      <Skeleton className="h-3 w-12" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : (
              <RecentIngestions
                ingestions={recentIngestions}
                viewAllHref={`/w/${slug}/studio/data`}
              />
            )}
          </div>

          <div className="space-y-6">
            <IngestionSettings
              workspaces={[{ slug: slug, name: workspace?.name ?? "Current Workspace" }]}
              models={models.map((m) => ({ id: m.id, name: m.name }))}
              workspaceSlug={slug}
            />
            <WorkspaceStorage
              usedBytes={workspace?.data_processed_bytes ?? 1.2 * 1024 * 1024 * 1024 * 1024}
              totalBytes={2 * 1024 * 1024 * 1024 * 1024}
            />
          </div>
        </div>
      </div>
    </>
  );
}
