"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusLabel } from "@/components/dashboard/StatusLabel";
import { EmptyState, Field, Group, Notice, Section, Table, Td, TextInput, Th } from "@/components/workbench";
import { type Competition, type KaggleInfo, fmtScore } from "./shared";

export interface KaggleSubmission {
  ref: string | number | null;
  date: string | null;
  description: string;
  file_name: string;
  status: string;
  public_score: number | null;
  private_score: number | null;
  error: string | null;
}

interface KaggleState {
  competition: string;
  url: string | null;
  connected: boolean;
  username: string | null;
  submissions: KaggleSubmission[];
  limits: { allowed_now: number | null; today: number | null } | null;
  problem: string | null;
  can_submit: boolean;
  refusal: string | null;
}

const kaggleKey = (api: string) => ["competition-kaggle", api];

/** What this account sent to Kaggle and today's quota, read with the person's own key. */
export function useKaggle(api: string, enabled: boolean) {
  return useQuery({
    queryKey: kaggleKey(api),
    queryFn: () => apiClient.get<KaggleState>(`${api}/kaggle`),
    enabled,
    refetchInterval: (q) =>
      (q.state.data as KaggleState | undefined)?.submissions.some((s) => s.status === "pending") ? 10_000 : false,
  });
}

export function kaggleFacts(k: KaggleInfo) {
  return [
    {
      label: "Competition",
      value: k.url ? (
        <a className="inline-flex items-center gap-1 text-link hover:underline" href={k.url} target="_blank" rel="noreferrer">
          {k.title || k.competition}
          <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      ) : (
        k.competition
      ),
    },
    { label: "Kaggle metric", value: k.metric ?? "—" },
    { label: "Deadline", value: k.deadline ? formatDate(k.deadline) : "—" },
    { label: "Per day", value: k.max_daily_submissions ? `${k.max_daily_submissions} submissions` : "—" },
    {
      label: "Files used",
      value: k.picked ? Object.values(k.picked).join(", ") : "—",
    },
    ...(k.left_out?.length ? [{ label: "Not used", value: k.left_out.join(", ") }] : []),
  ];
}

/** "Submit to Kaggle": only on a click, after a dialog naming the competition, the file and the quota. */
export function KaggleSubmitButton({ api, c, slug }: { api: string; c: Competition; slug: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const { data } = useKaggle(api, true);
  const k = c.kaggle!;

  const send = useMutation({
    mutationFn: () => apiClient.post<{ ref: string | null }>(`${api}/kaggle/submit`, { body: { message, confirm: true } }),
    onSuccess: () => {
      toast.success("Sent to Kaggle. The score appears in the Submission tab when Kaggle has it.");
      setMessage("");
      queryClient.invalidateQueries({ queryKey: kaggleKey(api) });
      queryClient.invalidateQueries({ queryKey: ["competition", slug, c.id] });
    },
  });

  const left = data?.limits?.allowed_now;
  const blocked = !data
    ? "Checking Kaggle…"
    : !data.connected
      ? "Connect your Kaggle account in Settings → Kaggle"
      : data.refusal || (left === 0 ? "No submissions left today on Kaggle" : null);

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => setOpen(true)}
        data-tour="competition-kaggle-submit"
        disabled={!!blocked}
        title={blocked ?? "Send submission.csv to Kaggle with your account"}
      >
        <Send className="h-3.5 w-3.5" />
        Submit to Kaggle
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Submit to Kaggle?"
        description={`submission.csv goes to ${k.title || k.competition} as ${data?.username ?? "your account"}. It uses one of today's submissions${
          left != null ? ` (${left} left)` : ""
        } and can't be taken back.`}
        confirmLabel="Submit"
        confirmVariant="default"
        loading={send.isPending}
        onConfirm={async () => {
          try {
            await send.mutateAsync();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Kaggle didn't take the submission");
          }
        }}
      >
        <div className="px-6 pt-2">
          <Field label="Description" hint="Shown on your Kaggle submissions page." htmlFor="kaggle-message">
            <TextInput
              id="kaggle-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={`Graphifai: ${c.name}`}
              maxLength={500}
            />
          </Field>
        </div>
      </ConfirmDialog>
    </>
  );
}

const STATUS: Record<string, { status: string; label: string }> = {
  pending: { status: "running", label: "Scoring" },
  complete: { status: "completed", label: "Scored" },
  error: { status: "failed", label: "Error" },
};

/** Your submissions to this competition, with Kaggle's scores (the leaderboard is the final word). */
export function KaggleSubmissions({ api, c, slug }: { api: string; c: Competition; slug: string }) {
  const { data, isLoading } = useKaggle(api, true);
  const estimate = c.report?.estimate.mean;

  return (
    <Section
      tour="competition-on-kaggle"
      title="On Kaggle"
      description="Your submissions to this competition, read with your own key. Compare the public score with the cross-validated estimate."
    >
      {isLoading ? null : !data?.connected ? (
        <Notice
          tone="info"
          action={
            <Button size="sm" variant="secondary" asChild>
              <Link href={`/w/${slug}/settings/kaggle`}>Settings → Kaggle</Link>
            </Button>
          }
        >
          Connect your Kaggle account to see your submissions and scores.
        </Notice>
      ) : data.problem ? (
        <Notice tone="warning">{data.problem}</Notice>
      ) : data.submissions.length === 0 ? (
        <EmptyState icon={Send} title="Nothing submitted yet" description="Use Submit to Kaggle at the top of the page." />
      ) : (
        <Group>
          <Table>
            <thead>
              <tr>
                <Th>Sent</Th>
                <Th>Description</Th>
                <Th>Status</Th>
                <Th align="right">Public score</Th>
                <Th align="right">Private score</Th>
              </tr>
            </thead>
            <tbody>
              {data.submissions.map((s, i) => {
                const st = STATUS[s.status] ?? { status: "pending", label: s.status };
                return (
                  <tr key={String(s.ref ?? i)}>
                    <Td>{s.date ? formatDate(s.date) : "—"}</Td>
                    <Td className="max-w-[18rem] truncate">
                      <span title={s.error ?? s.description}>{s.error ?? s.description ?? s.file_name}</span>
                    </Td>
                    <Td>
                      <StatusLabel status={st.status} label={st.label} />
                    </Td>
                    <Td align="right" className="tabular-nums">{fmtScore(s.public_score)}</Td>
                    <Td align="right" className="tabular-nums">{fmtScore(s.private_score)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Group>
      )}
      {data?.limits && (
        <p className="text-subhead text-muted-foreground">
          {data.limits.today ?? 0} sent today
          {data.limits.allowed_now != null && `, ${data.limits.allowed_now} left`}
          {estimate != null && ` · cross-validated estimate ${fmtScore(estimate)}`}
        </p>
      )}
    </Section>
  );
}
