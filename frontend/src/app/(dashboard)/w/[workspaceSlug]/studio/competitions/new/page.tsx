"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useDropzone } from "react-dropzone";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileSpreadsheet, Loader2, Sparkles, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { attachFile } from "@/lib/uploads";
import { cn, formatBytes } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/motion";
import { MainPane, Section, Group, Field, NativeSelect, TextArea, TextInput, Notice } from "@/components/workbench";
import type { Competition } from "@/components/dashboard/competition/shared";

type Role = "train" | "test" | "sample";
type Source = "files" | "kaggle";

interface DatasetRow {
  id: string;
  name: string;
  status?: string;
  row_count?: number | null;
}

const ROLES: { role: Role; label: string; hint: string; required: boolean }[] = [
  { role: "train", label: "Training file", hint: "Has the column to predict (train.csv).", required: true },
  { role: "test", label: "Test file", hint: "The rows to predict, without that column (test.csv).", required: true },
  {
    role: "sample",
    label: "Sample submission",
    hint: "The format the competition expects (sample_submission.csv). Optional, but it fixes the columns and row order.",
    required: false,
  },
];

const STEPS: [string, string][] = [
  ["Read", "The files name the id, the target and the submission format; the brief names the metric."],
  ["Confirm", "You check every choice before anything runs, and can change any of them."],
  ["Validate", "Folds that look like the test: groups kept together, time kept in order, train vs test compared."],
  ["Search and blend", "Boosted trees, forests and linear models on the competition's metric, the best ones tuned and blended."],
  ["Submit", "submission.csv matched to the sample by id and checked, with a notebook and a deck."],
];

function FileSlot({
  slug,
  role,
  label,
  hint,
  required,
  datasets,
  value,
  onChange,
  prefix,
}: {
  slug: string;
  role: Role;
  label: string;
  hint: string;
  required: boolean;
  datasets: DatasetRow[];
  value: string;
  onChange: (id: string) => void;
  prefix: string;
}) {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState<File | null>(null);

  const onDrop = useCallback(
    async (accepted: File[]) => {
      const file = accepted[0];
      if (!file) return;
      setUploading(file);
      const form = new FormData();
      form.append("name", `${prefix ? `${prefix} – ` : ""}${file.name.replace(/\.[^/.]+$/, "")}`);
      try {
        await attachFile(form, slug, file, { file: "file", key: "upload_key", filename: "upload_filename" });
        const created = await apiClient.upload<{ id: string }>(`/workspaces/${slug}/datasets/upload`, form);
        await queryClient.invalidateQueries({ queryKey: ["datasets", slug] });
        onChange(created.id);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Upload failed");
      } finally {
        setUploading(null);
      }
    },
    [slug, prefix, onChange, queryClient]
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    maxFiles: 1,
    noClick: true,
    accept: {
      "text/csv": [".csv"],
      "text/plain": [".csv"],
      "application/json": [".json"],
      "application/x-parquet": [".parquet"],
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
    },
  });
  const chosen = datasets.find((d) => d.id === value);

  return (
    <div
      {...getRootProps()}
      className={cn(
        "rounded-[12px] p-4 ring-1 transition-colors",
        isDragActive ? "bg-primary/[0.06] ring-primary" : "bg-background/50 ring-separator"
      )}
    >
      <input {...getInputProps()} aria-label={`${label} file`} />
      <div className="flex flex-wrap items-start gap-3">
        <span
          className={cn(
            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]",
            chosen ? "bg-success-wash text-success" : "bg-fill text-muted-foreground"
          )}
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : chosen ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <FileSpreadsheet className="h-4 w-4" />
          )}
        </span>
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-callout font-medium text-foreground">
            {label}
            {!required && <span className="font-normal text-muted-foreground"> · optional</span>}
          </p>
          <p className="mt-0.5 text-subhead text-muted-foreground">
            {uploading ? `Uploading ${uploading.name} (${formatBytes(uploading.size)})…` : hint}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 @xl:w-auto">
          <NativeSelect
            data-tour={`competition-file-${role}`}
            aria-label={`Choose the ${label.toLowerCase()} from your data`}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="min-w-0 flex-1 @xl:w-56 @xl:flex-none"
          >
            <option value="">{required ? "Choose from your data" : "None"}</option>
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </NativeSelect>
          <Button size="sm" variant="secondary" onClick={open} disabled={!!uploading}>
            <Upload className="h-3.5 w-3.5" />
            Upload
          </Button>
          {value && !required && (
            <Button size="icon-sm" variant="ghost" onClick={() => onChange("")} aria-label="Remove the sample submission">
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function NewCompetitionPage() {
  const slug = useParams().workspaceSlug as string;
  const router = useRouter();
  const queryClient = useQueryClient();
  const base = `/w/${slug}/studio/competitions`;
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  const [files, setFiles] = useState<Record<Role, string>>({ train: "", test: "", sample: "" });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<Source>("files");
  const [kaggleRef, setKaggleRef] = useState("");

  const { data: kaggle } = useQuery({
    queryKey: ["kaggle-connection"],
    queryFn: () => apiClient.get<{ connected: boolean; username: string | null }>("/auth/me/kaggle"),
  });
  const { data } = useQuery({
    queryKey: ["datasets", slug, "competition-files"],
    queryFn: () => apiClient.get<{ data: DatasetRow[] }>(`/workspaces/${slug}/datasets`, { params: { limit: 100 } }),
  });
  const datasets = data?.data ?? [];
  const distinct = new Set(Object.values(files).filter(Boolean)).size === Object.values(files).filter(Boolean).length;
  const ready =
    source === "kaggle"
      ? kaggleRef.trim() && kaggle?.connected
      : name.trim() && files.train && files.test && distinct;

  async function create() {
    if (!ready) return;
    setCreating(true);
    setError(null);
    try {
      if (source === "kaggle") {
        const created = await apiClient.post<Competition>(`/workspaces/${slug}/competitions/from-kaggle`, {
          body: { competition: kaggleRef.trim(), name: name.trim() || null },
        });
        queryClient.invalidateQueries({ queryKey: ["competitions", slug] });
        router.push(`${base}/${created.id}`);
        return;
      }
      const created = await apiClient.post<Competition>(`/workspaces/${slug}/competitions`, {
        body: {
          name: name.trim(),
          brief,
          train_dataset_id: files.train,
          test_dataset_id: files.test,
          sample_dataset_id: files.sample || null,
        },
      });
      queryClient.invalidateQueries({ queryKey: ["competitions", slug] });
      router.push(`${base}/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read the competition");
      setCreating(false);
    }
  }

  return (
    <MainPane
      title="New competition"
      meta="A Kaggle-style brief and its files in; a checked submission, notebook and deck out"
      back={{ href: base, label: "Competitions" }}
      actions={
        <Button size="sm" variant="primary" onClick={create} disabled={!ready || creating} data-tour="competition-submit">
          {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {creating ? "Reading…" : source === "kaggle" ? "Import" : "Read the brief"}
        </Button>
      }
    >
      <div className="grid gap-8 @3xl:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="space-y-8">
          <SegmentedControl<Source>
            ariaLabel="Where the competition comes from"
            value={source}
            onChange={(v) => {
              setSource(v);
              setError(null);
            }}
            options={[
              { value: "files", label: "Brief and files" },
              { value: "kaggle", label: "From Kaggle" },
            ]}
          />
          {source === "kaggle" ? (
            <Section
              title="Kaggle competition"
              description="The brief, the metric and the train, test and sample submission files are fetched with your own Kaggle account. Nothing is submitted until you ask."
            >
              {kaggle && !kaggle.connected && (
                <Notice
                  tour="competition-kaggle-connect"
                  tone="info"
                  title="Connect your Kaggle account first"
                  action={
                    <Button size="sm" variant="secondary" asChild>
                      <Link href={`/w/${slug}/settings/kaggle`}>Settings → Kaggle</Link>
                    </Button>
                  }
                >
                  Imports and submissions use your own key.
                </Notice>
              )}
              <Field
                tour="competition-kaggle-ref"
                label="Competition"
                htmlFor="kaggle-ref"
                hint="Its address (kaggle.com/competitions/…) or short name. Join it and accept its rules on Kaggle first."
              >
                <TextInput
                  id="kaggle-ref"
                  value={kaggleRef}
                  onChange={(e) => setKaggleRef(e.target.value)}
                  placeholder="https://www.kaggle.com/competitions/playground-series-…"
                  maxLength={300}
                />
              </Field>
              <Field label="Name" hint="Optional: the competition's title is used otherwise." htmlFor="competition-name">
                <TextInput id="competition-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={256} />
              </Field>
              {error && <Notice tone="destructive" title="Couldn't import the competition">{error}</Notice>}
            </Section>
          ) : (
          <>
          <Section title="Competition">
            <Field label="Name" htmlFor="competition-name" tour="competition-name">
              <TextInput
                id="competition-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="House prices, Titanic, …"
                maxLength={256}
              />
            </Field>
            <Field
              tour="competition-brief"
              label="Brief"
              htmlFor="competition-brief"
              hint="Paste the competition's Overview and Evaluation text. The metric is read from it; nothing in it is run."
            >
              <TextArea
                id="competition-brief"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                rows={9}
                maxLength={50000}
                placeholder="Submissions are evaluated on Root-Mean-Squared-Error (RMSE) between the logarithm of the predicted value and the logarithm of the observed sales price…"
              />
            </Field>
          </Section>

          <Section tour="competition-files" title="Files" description="Upload each file or choose one you already added to Data.">
            <div className="space-y-3">
              {ROLES.map((r) => (
                <FileSlot
                  key={r.role}
                  slug={slug}
                  {...r}
                  datasets={datasets}
                  value={files[r.role]}
                  onChange={(id) => setFiles((f) => ({ ...f, [r.role]: id }))}
                  prefix={name.trim()}
                />
              ))}
            </div>
            {!distinct && <Notice tone="warning">Choose a different file for each role.</Notice>}
            {error && <Notice tone="destructive" title="Couldn't read the competition">{error}</Notice>}
          </Section>
          </>
          )}
        </div>

        <aside className="space-y-3" data-tour="competition-steps">
          <h2 className="text-section text-foreground">What happens next</h2>
          <Group rows>
            {STEPS.map(([title, text], i) => (
              <div key={title} className="flex gap-3 px-4 py-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold tabular-nums text-primary">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-callout font-medium text-foreground">{title}</p>
                  <p className="mt-0.5 text-subhead text-muted-foreground">{text}</p>
                </div>
              </div>
            ))}
          </Group>
          <p className="text-subhead text-muted-foreground">
            Built for tabular competitions with one target. Expect a strong, honest baseline and a valid file; the
            leaderboard is the final word.
          </p>
        </aside>
      </div>
    </MainPane>
  );
}
