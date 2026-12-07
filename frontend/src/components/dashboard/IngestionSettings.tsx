"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Settings2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

interface IngestionSettingsProps {
  workspaces?: Array<{ slug: string; name: string }>;
  models?: Array<{ id: string; name: string }>;
  workspaceSlug?: string;
  className?: string;
}

export function IngestionSettings({
  workspaces = [],
  models = [],
  workspaceSlug,
  className,
}: IngestionSettingsProps) {
  const router = useRouter();
  const [targetWorkspace, setTargetWorkspace] = useState(workspaces[0]?.slug ?? "");
  const [associatedModel, setAssociatedModel] = useState("__none__");
  const [autoCleaning, setAutoCleaning] = useState(true);
  const [dataEncryption, setDataEncryption] = useState(true);
  const [schemaStrictness, setSchemaStrictness] = useState(false);

  return (
    <Card className={cn("border-border/60 bg-card/80", className)}>
      <CardContent className="p-5">
        <div className="flex items-center gap-2 mb-5">
          <Settings2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <h3 className="text-[15px] font-semibold text-foreground">Ingestion Settings</h3>
        </div>

        <div className="space-y-5">
          <div className="space-y-2">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Target Workspace
            </label>
            <Select value={targetWorkspace} onValueChange={setTargetWorkspace}>
              <SelectTrigger aria-label="Select target workspace">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {workspaces.length > 0 ? (
                  workspaces.map((w) => (
                    <SelectItem key={w.slug} value={w.slug}>
                      {w.name}
                    </SelectItem>
                  ))
                ) : (
                  <SelectItem value="none" disabled>No workspaces available</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Associated Model
              <span className="font-normal normal-case ml-1">(optional)</span>
            </label>
            <Select value={associatedModel} onValueChange={setAssociatedModel}>
              <SelectTrigger aria-label="Select associated model">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">None</SelectItem>
                {models.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
                {workspaceSlug && (
                  <>
                    <div className="my-1 h-px bg-border" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        router.push(`/w/${workspaceSlug}/models/train`);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-smooth cursor-pointer outline-none"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Train New Model
                    </button>
                  </>
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-4 pt-1">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[13px] font-semibold text-foreground">Auto-Cleaning</p>
                <p className="text-[12px] text-muted-foreground">Fix missing values &amp; outliers</p>
              </div>
              <Switch
                checked={autoCleaning}
                onCheckedChange={setAutoCleaning}
                aria-label="Toggle auto-cleaning"
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-[13px] font-semibold text-foreground">Data Encryption</p>
                <p className="text-[12px] text-muted-foreground">AES-256 at rest &amp; transit</p>
              </div>
              <Switch
                checked={dataEncryption}
                onCheckedChange={setDataEncryption}
                aria-label="Toggle data encryption"
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-[13px] font-semibold text-foreground">Schema Strictness</p>
                <p className="text-[12px] text-muted-foreground">Reject non-conforming rows</p>
              </div>
              <Switch
                checked={schemaStrictness}
                onCheckedChange={setSchemaStrictness}
                aria-label="Toggle schema strictness"
              />
            </div>
          </div>

          <Button className="w-full mt-2" variant="default">
            Update Configuration
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
