"use client";

import { useParams, useRouter } from "next/navigation";
import { useState, useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { attachFile } from "@/lib/uploads";
import { usePlatform } from "@/lib/platform";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatBytes } from "@/lib/utils";
import { MainPane, Section, Group, Field } from "@/components/workbench";

const STEPS: [string, string][] = [
  ["Profile", "Every column gets a type, its gaps, outliers and a chart."],
  ["Relationships", "Correlations between numbers and categories, and columns that go missing together."],
  ["Summary", "A written overview and suggestions, when an AI provider is set."],
  ["Ready to train", "Pick a column to predict; leaks and imbalance are checked first."],
];

export default function UploadDatasetPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const slug = params.workspaceSlug as string;
  const base = `/w/${slug}/studio/data`;
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [isUploading, setIsUploading] = useState(false);

  const onDrop = useCallback((accepted: File[]) => {
    if (accepted.length > 0) setFile(accepted[0]);
  }, []);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    maxFiles: 1,
    maxSize: 500 * 1024 * 1024,
    noClick: true,
    accept: {
      "text/csv": [".csv"],
      "text/plain": [".csv"],
      "application/json": [".json"],
      "application/x-parquet": [".parquet"],
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
      "application/vnd.ms-excel": [".xls"],
      "application/zip": [".zip"],
      "application/x-zip-compressed": [".zip"],
    },
  });

  const uploadMb = usePlatform().limits.upload_mb_max;

  async function handleUpload() {
    if (!file) return;
    setIsUploading(true);
    const formData = new FormData();
    formData.append("name", file.name.replace(/\.[^/.]+$/, ""));
    if (description.trim()) formData.append("description", description.trim());
    try {
      await attachFile(formData, slug, file, { file: "file", key: "upload_key", filename: "upload_filename" });
      const created = await apiClient.upload<{ id?: string }>(`/workspaces/${slug}/datasets/upload`, formData);
      toast.success("Uploaded. Analysis has started.");
      queryClient.invalidateQueries({ queryKey: ["datasets", slug] });
      router.push(created?.id ? `${base}/${created.id}` : base);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <MainPane
      title="Upload data"
      meta={`CSV, Excel, Parquet or JSON up to ${uploadMb} MB, or a .zip of image folders`}
      back={{ href: base, label: "Data" }}
      actions={
        <Button size="sm" variant="primary" onClick={handleUpload} disabled={!file || isUploading} data-tour="upload-submit">
          {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {isUploading ? "Uploading…" : "Upload"}
        </Button>
      }
    >
      <div className="grid gap-8 @3xl:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="space-y-8">
          <Section title="File" tour="upload-file">
            <div
              {...getRootProps()}
              className={cn(
                "flex flex-col items-center justify-center gap-3 rounded-[12px] border border-dashed px-6 py-12 text-center transition-colors",
                isDragActive ? "border-primary bg-primary/[0.06]" : "border-separator bg-background/50"
              )}
              aria-label="Drop a file here"
            >
              <input {...getInputProps()} />
              {file ? (
                <>
                  <FileText className="h-8 w-8 text-primary" strokeWidth={1.5} aria-hidden="true" />
                  <div>
                    <p className="text-callout font-medium text-foreground">{file.name}</p>
                    <p className="text-subhead text-muted-foreground">{formatBytes(file.size)}</p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setFile(null)}>
                    <X className="h-3.5 w-3.5" />
                    Remove
                  </Button>
                </>
              ) : (
                <>
                  <Upload className="h-8 w-8 text-muted-foreground/70" strokeWidth={1.5} aria-hidden="true" />
                  <div>
                    <p className="text-callout font-medium text-foreground">Drop a file here</p>
                    <p className="mt-0.5 max-w-md text-subhead text-muted-foreground">
                      For image classification, a .zip with one folder per class (cat/1.jpg, dog/2.jpg), at most 5,000 images and 200 MB.
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={open}>
                    Choose file…
                  </Button>
                </>
              )}
            </div>
          </Section>

          <Section tour="upload-description" title="Description" description="Optional. Helps your team, and the AI summary, understand the data.">
            <Field label="What is this data?" htmlFor="ds-desc">
              <Textarea
                id="ds-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Purpose, source, known issues…"
                rows={3}
              />
            </Field>
          </Section>

          <Section tour="upload-code" title="From code" description="The same upload over the API.">
            <Group padded>
              <code className="block overflow-x-auto whitespace-pre font-mono text-subhead text-foreground">
                {`POST /api/v1/workspaces/${slug}/datasets/upload\n  file=@data.csv  name=…  description=…`}
              </code>
            </Group>
          </Section>
        </div>

        <Section title="What happens next" tour="upload-next">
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
