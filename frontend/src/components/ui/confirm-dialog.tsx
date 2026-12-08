"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { AlertTriangle, X, Loader2 } from "lucide-react";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmVariant?: "default" | "destructive";
  onConfirm: () => void | Promise<void>;
  loading?: boolean;
  requireInput?: string;
  inputPlaceholder?: string;
  children?: React.ReactNode;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  confirmVariant = "destructive",
  onConfirm,
  loading = false,
  requireInput,
  inputPlaceholder,
  children,
}: ConfirmDialogProps) {
  const [inputValue, setInputValue] = useState("");
  const [confirming, setConfirming] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);

  const canConfirm = !requireInput || inputValue === requireInput;
  const isLoading = loading || confirming;

  useEffect(() => {
    if (!open) {
      setInputValue("");
      setConfirming(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [open, onOpenChange]);

  const handleConfirm = async () => {
    setConfirming(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setConfirming(false);
    }
  };

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center">
      <div
        ref={overlayRef}
        className="absolute inset-0 bg-black/30 backdrop-blur-[2px] dark:bg-black/50"
        onClick={() => !isLoading && onOpenChange(false)}
      />
      <div className="relative z-10 w-full max-w-md mx-4 rounded-[22px] bg-popover shadow-xl ring-1 ring-black/[0.05] dark:ring-white/10 animate-[dialog-in_.32s_cubic-bezier(.22,1,.36,1)]">
        <div className="flex items-start justify-between p-6 pb-0">
          <div className="flex items-center gap-3">
            <div className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
              confirmVariant === "destructive" ? "bg-destructive/10" : "bg-primary/10"
            )}>
              <AlertTriangle className={cn(
                "h-5 w-5",
                confirmVariant === "destructive" ? "text-destructive" : "text-primary"
              )} />
            </div>
            <h2 className="text-headline text-foreground">{title}</h2>
          </div>
          <button
            onClick={() => onOpenChange(false)}
            className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-fill transition-smooth"
            disabled={isLoading}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 pt-4 pb-2">
          <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
        </div>

        {children}

        {requireInput && (
          <div className="px-6 pt-3">
            <Input
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={inputPlaceholder || `Type "${requireInput}" to confirm`}
              className="text-sm"
              autoFocus
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-3 p-6 pt-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isLoading}
          >
            Cancel
          </Button>
          <Button
            variant={confirmVariant}
            size="sm"
            onClick={handleConfirm}
            disabled={!canConfirm || isLoading}
          >
            {isLoading && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
