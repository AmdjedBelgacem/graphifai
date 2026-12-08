"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trophy } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SegmentedControl } from "@/components/motion";
import { MainPane, Section, Group, Field, TextInput, TextArea, Notice, Tag } from "@/components/workbench";
import type { Back } from "./GeneralSection";

interface KaggleStatus {
  connected: boolean;
  username: string | null;
  kind: "token" | "key" | null;
  problem: string | null;
}

type Mode = "token" | "key" | "json";

/** Your own Kaggle account: imports competitions and sends submissions only when you ask. */
export function KaggleSection({ back }: { back: Back }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("token");
  const [token, setToken] = useState("");
  const [username, setUsername] = useState("");
  const [key, setKey] = useState("");
  const [kaggleJson, setKaggleJson] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["kaggle-connection"],
    queryFn: () => apiClient.get<KaggleStatus>("/auth/me/kaggle"),
  });

  const reset = () => {
    setToken("");
    setKey("");
    setKaggleJson("");
  };

  const connect = useMutation({
    mutationFn: () =>
      apiClient.put<KaggleStatus>("/auth/me/kaggle", {
        body:
          mode === "token"
            ? { token, username: username || null }
            : mode === "key"
              ? { username, key }
              : { kaggle_json: kaggleJson },
      }),
    onSuccess: (status) => {
      queryClient.setQueryData(["kaggle-connection"], status);
      reset();
      toast.success("Kaggle connected");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const disconnect = useMutation({
    mutationFn: () => apiClient.delete<KaggleStatus>("/auth/me/kaggle"),
    onSuccess: (status) => {
      queryClient.setQueryData(["kaggle-connection"], status);
      setConfirmDisconnect(false);
      toast.success("Kaggle disconnected");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const ready =
    mode === "token" ? token.trim().length > 0 : mode === "key" ? username.trim() && key.trim() : kaggleJson.trim();

  return (
    <MainPane
      title="Kaggle"
      meta="Your own Kaggle account, to import competitions and send submissions."
      back={back}
      actions={
        data?.connected ? (
          <Button size="sm" variant="ghost" onClick={() => setConfirmDisconnect(true)} data-tour="settings-kaggle-disconnect">
            Disconnect
          </Button>
        ) : undefined
      }
    >
      <Section title="Connection" tour="settings-kaggle-connection">
        {isLoading ? (
          <Skeleton className="h-16 max-w-2xl rounded-xl" />
        ) : data?.connected ? (
          <Group padded className="max-w-2xl">
            <div className="flex items-center gap-3">
              <Trophy className="h-5 w-5 text-primary" aria-hidden />
              <div className="min-w-0">
                <p className="text-callout font-medium">
                  Connected{data.username ? ` as ${data.username}` : ""}
                </p>
                <p className="text-subhead text-muted-foreground">
                  {data.kind === "token" ? "API token" : "Username and API key"}, checked with Kaggle and stored
                  encrypted. It is never shown again.
                </p>
              </div>
              <Tag tone="success" className="ml-auto">
                Connected
              </Tag>
            </div>
          </Group>
        ) : (
          <div className="max-w-2xl space-y-3">
            {data?.problem && <Notice tone="warning">{data.problem}</Notice>}
            <p className="text-callout text-muted-foreground">
              Create a token on{" "}
              <a className="text-link underline-offset-2 hover:underline" href="https://www.kaggle.com/settings" target="_blank" rel="noreferrer">
                kaggle.com/settings
              </a>{" "}
              (API → Create New Token). Each person connects their own account; imports and submissions use it.
            </p>
          </div>
        )}
      </Section>

      <Section
        tour="settings-kaggle-connect"
        title={data?.connected ? "Replace the key" : "Connect"}
        description="Checked with Kaggle before it is saved."
      >
        <Group padded className="max-w-2xl space-y-4">
          <SegmentedControl<Mode>
            ariaLabel="Kind of credentials"
            size="sm"
            value={mode}
            onChange={setMode}
            options={[
              { value: "token", label: "API token" },
              { value: "key", label: "Username + key" },
              { value: "json", label: "kaggle.json" },
            ]}
          />
          {mode === "token" && (
            <div className="grid gap-4 @xl:grid-cols-2">
              <Field label="API token" htmlFor="kg-token" className="@xl:col-span-2">
                <TextInput
                  id="kg-token"
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="KGAT_…"
                  className="font-mono"
                />
              </Field>
              <Field label="Username" hint="Optional, shown here" htmlFor="kg-user-t">
                <TextInput id="kg-user-t" value={username} onChange={(e) => setUsername(e.target.value)} />
              </Field>
            </div>
          )}
          {mode === "key" && (
            <div className="grid gap-4 @xl:grid-cols-2">
              <Field label="Username" htmlFor="kg-user">
                <TextInput id="kg-user" value={username} onChange={(e) => setUsername(e.target.value)} />
              </Field>
              <Field label="API key" htmlFor="kg-key">
                <TextInput
                  id="kg-key"
                  type="password"
                  autoComplete="off"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  className="font-mono"
                />
              </Field>
            </div>
          )}
          {mode === "json" && (
            <Field label="Contents of kaggle.json" htmlFor="kg-json">
              <TextArea
                id="kg-json"
                rows={3}
                value={kaggleJson}
                onChange={(e) => setKaggleJson(e.target.value)}
                placeholder='{"username": "…", "key": "…"}'
                className="font-mono"
              />
            </Field>
          )}
          <div className="flex justify-end">
            <Button size="sm" onClick={() => connect.mutate()} data-tour="settings-kaggle-check" disabled={!ready || connect.isPending}>
              {connect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {data?.connected ? "Check and replace" : "Check and connect"}
            </Button>
          </div>
        </Group>
      </Section>

      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Disconnect Kaggle?"
        description="Your saved key is deleted. Imported competitions stay; importing and submitting need a key again."
        confirmLabel="Disconnect"
        onConfirm={() => disconnect.mutate()}
      />
    </MainPane>
  );
}
