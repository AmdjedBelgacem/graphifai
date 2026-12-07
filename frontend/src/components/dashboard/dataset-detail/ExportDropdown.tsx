"use client";

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import {
  FileText, BarChart3, Presentation, Sparkles,
  ChevronDown, Loader2, Download,
} from "lucide-react";
import { toast } from "sonner";

interface ExportDropdownProps {
  slug: string;
  datasetId: string;
  datasetName: string;
}

interface ModelOption {
  id: string;
  name: string;
  algorithm: string;
  status: string;
  metrics: Record<string, number> | null;
}

type ExportType = "notebook" | "powerbi" | "pptx" | "pptx-ai";

const EXPORT_CONFIG: { type: ExportType; icon: typeof FileText; label: string; subtitle: string }[] = [
  { type: "notebook", icon: FileText, label: "Training notebook", subtitle: "Reproduces this model .ipynb" },
  { type: "powerbi", icon: BarChart3, label: "Power BI", subtitle: "Multi-sheet .xlsx" },
  { type: "pptx", icon: Presentation, label: "Presentation", subtitle: "12-slide .pptx" },
  { type: "pptx-ai", icon: Sparkles, label: "AI Presentation", subtitle: "Report + AI insights .pptx" },
];

export function ExportDropdown({ slug, datasetId, datasetName }: ExportDropdownProps) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState<{ type: ExportType; modelId?: string } | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLDivElement>(null);

  const { data: lineage } = useQuery({
    queryKey: ["dataset-lineage", datasetId],
    queryFn: () =>
      apiClient.get<{ models_trained: ModelOption[] }>(
        `/workspaces/${slug}/datasets/${datasetId}/lineage`,
      ),
  });

  const models = (lineage?.models_trained ?? []).filter((m) => m.status === "completed");

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) setOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const handleToggle = () => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
    }
    setOpen(!open);
  };

  const handleExport = async (type: ExportType, modelId?: string, modelName?: string) => {
    setExporting({ type, modelId });
    setOpen(false);

    try {
      const token = (await import("@/stores/authStore")).useAuthStore.getState().accessToken;
      const baseUrl = process.env.NEXT_PUBLIC_API_URL || "/api/v1";

      let url: string;
      let filename: string;

      if (type === "notebook") {
        url = modelId
          ? `${baseUrl}/workspaces/${slug}/datasets/${datasetId}/notebook?model_id=${modelId}`
          : `${baseUrl}/workspaces/${slug}/datasets/${datasetId}/notebook?exploration=true`;
        filename = modelId ? `${modelName ?? "model"}_training.ipynb` : `${datasetName}_exploration.ipynb`;
      } else {
        url = `${baseUrl}/workspaces/${slug}/datasets/${datasetId}/export/${type}?model_id=${modelId}`;
        const prefix = datasetId.slice(0, 8);
        const suffix = type === "powerbi" ? "powerbi.xlsx" : type === "pptx" ? "analysis.pptx" : "ai_presentation.pptx";
        filename = `${prefix}_${modelName ?? "model"}_${suffix}`;
      }

      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: "Export failed" }));
        throw new Error(err.detail || "Export failed");
      }

      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);

      const labels: Record<ExportType, string> = {
        notebook: "Notebook downloaded",
        powerbi: "Power BI export downloaded",
        pptx: "Presentation downloaded",
        "pptx-ai": "AI presentation downloaded",
      };
      toast.success(labels[type]);
    } catch (err: any) {
      toast.error(err.message || "Export failed");
    } finally {
      setExporting(null);
    }
  };

  const isLoading = !!exporting;

  return (
    <>
      <div ref={btnRef}>
        <Button
          variant="outline"
          size="sm"
          onClick={handleToggle}
          disabled={isLoading}
          className="h-8 text-[11px] px-3 gap-1"
        >
          {isLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          {isLoading ? "Exporting..." : "Export"}
          {!isLoading && <ChevronDown className="h-3 w-3" />}
        </Button>
      </div>

      {open && menuPos && createPortal(
        <div
          className="fixed z-[9999] w-56 rounded-lg border bg-popover p-1 shadow-lg"
          style={{ top: menuPos.top, right: menuPos.right }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* Notebook — direct action */}
          <button
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-accent transition-colors disabled:opacity-50"
            onClick={() => handleExport("notebook")}
            disabled={isLoading}
          >
            <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
            <div className="text-left flex-1 min-w-0">
              <p className="font-medium">Exploration notebook</p>
              <p className="text-[11px] text-muted-foreground truncate">Missing values, distributions, correlations .ipynb</p>
            </div>
          </button>

          <div className="mx-2 my-1 border-t" />

          {models.length === 0 ? (
            <div className="px-3 py-4 text-center text-[11px] text-muted-foreground">
              Train a model first to enable<br />training notebook, Power BI &amp; presentation exports
            </div>
          ) : (
            EXPORT_CONFIG.map(({ type, icon: Icon, label, subtitle }) => {
              const isExportingType = exporting?.type === type;
              return (
                <div key={type}>
                  <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    <Icon className="h-3 w-3" />
                    {label}
                  </div>
                  {models.map((m) => {
                    const isThisExporting = isExportingType && exporting?.modelId === m.id;
                    return (
                      <button
                        key={m.id}
                        className="flex w-full items-center gap-3 rounded-md px-3 py-2 pl-8 text-sm hover:bg-accent transition-colors disabled:opacity-50"
                        onClick={() => handleExport(type, m.id, m.name)}
                        disabled={isLoading}
                      >
                        {isThisExporting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Download className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        )}
                        <div className="text-left flex-1 min-w-0">
                          <p className="truncate text-[12px]">{m.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">{m.algorithm}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
