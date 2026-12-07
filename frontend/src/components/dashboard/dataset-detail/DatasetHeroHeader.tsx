"use client";

import { memo } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Rocket, ChevronRight } from "lucide-react";
import { ExportDropdown } from "./ExportDropdown";

import { useState, useRef, useEffect } from "react";

interface DatasetHeroHeaderProps {
  slug: string;
  datasetId: string;
  name: string;
  description: string | null;
  fileFormat: string;
  status: string;
  createdAt: string | null;
  onDeployToTraining: () => void;
  onRename: (newName: string) => void;
}

function formatDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export const DatasetHeroHeader = memo(function DatasetHeroHeader({
  slug,
  datasetId,
  name,
  description,
  fileFormat,
  status,
  createdAt,
  onDeployToTraining,
  onRename,
}: DatasetHeroHeaderProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setEditValue(name);
  }, [name]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const handleStartEdit = () => {
    setEditValue(name);
    setEditing(true);
  };

  const handleSave = () => {
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== name) {
      onRename(trimmed);
    }
    setEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleSave();
    if (e.key === "Escape") setEditing(false);
  };

  return (
    <div className="animate-fade-in-up rounded-xl border border-border/40 bg-gradient-to-br from-card via-card to-muted/30 overflow-hidden p-4 sm:p-5">
        {/* Breadcrumb */}
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mb-3">
          <button
            onClick={() => router.push(`/w/${slug}/studio/data`)}
            className="hover:text-foreground transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            Data
          </button>
          <ChevronRight className="h-3 w-3" />
          <span className="text-foreground font-medium truncate max-w-[180px]">{name}</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/10">
              <svg className="h-5 w-5 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <ellipse cx="12" cy="5" rx="9" ry="3" />
                <path d="M3 5V19A9 3 0 0 0 21 19V5" />
                <path d="M3 12A9 3 0 0 0 21 12" />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 mb-1">
                <Badge variant="secondary" className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0 h-3.5">
                  {fileFormat?.toUpperCase() ?? "CSV"}
                </Badge>
                <Badge
                  variant={status === "completed" ? "success" : status === "failed" ? "destructive" : "warning"}
                  className="text-[9px] px-1.5 py-0 h-3.5"
                >
                  {status === "completed" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 mr-1 animate-pulse" />
                  )}
                  {status}
                </Badge>
                {createdAt && (
                  <span className="text-[10px] text-muted-foreground/60">
                    {formatDate(createdAt)}
                  </span>
                )}
              </div>
              {editing ? (
                <input
                  ref={inputRef}
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onBlur={handleSave}
                  onKeyDown={handleKeyDown}
                  className="text-lg sm:text-xl font-bold tracking-tight text-foreground bg-transparent border-b-2 border-primary/50 outline-none w-full max-w-md pb-0.5"
                />
              ) : (
                <h1
                  className="text-lg sm:text-xl font-bold tracking-tight text-foreground truncate cursor-pointer hover:text-primary transition-colors group flex items-center gap-2"
                  onClick={handleStartEdit}
                  title="Click to rename"
                >
                  <span className="truncate">{name}</span>
                  <svg className="h-3.5 w-3.5 text-muted-foreground/30 group-hover:text-muted-foreground/60 transition-colors shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                  </svg>
                </h1>
              )}
              {description && (
                <p className="text-[12px] text-muted-foreground/70 mt-0.5 line-clamp-1 max-w-lg">
                  {description}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <ExportDropdown slug={slug} datasetId={datasetId} datasetName={name} />
            <Button
              size="sm"
              onClick={onDeployToTraining}
              className="h-8 text-[11px] px-3"
            >
              <Rocket className="h-3.5 w-3.5 mr-1.5" />
              Train Model
            </Button>
          </div>
        </div>
    </div>
  );
});
