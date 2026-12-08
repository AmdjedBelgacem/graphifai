"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/*
 * The only building blocks inside a pane. Rules:
 *  - A pane body is a column of Sections (title + body), spaced 32 px apart. No cards.
 *  - The one box is a Group (12 px radius, hairline ring) for lists, tables and charts.
 *  - Numbers sit in a MetricStrip; facts in Properties (inspector) or a PropertyGrid.
 *  - Text: section title 15 semibold, content 14 (`text-callout`), secondary 13 muted.
 *    No uppercase micro-labels, nothing below 11 px.
 */

export function Section({
  title,
  description,
  actions,
  children,
  className,
  id,
  tour,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
  /** A `data-tour` id for the tutorial. */
  tour?: string;
}) {
  return (
    <section id={id} data-tour={tour} className={cn("min-w-0 space-y-3", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            {title && <h2 className="text-section text-foreground">{title}</h2>}
            {description && <p className="mt-0.5 text-subhead text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** The one container: a hairline-ringed, 12 px-radius box. `rows` puts hairlines between children. */
export function Group({
  children,
  className,
  padded,
  rows,
  tour,
}: {
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
  rows?: boolean;
  tour?: string;
}) {
  return (
    <div
      data-tour={tour}
      className={cn(
        "min-w-0 overflow-hidden rounded-[12px] bg-card ring-1 ring-separator",
        padded && "p-4",
        rows && "divide-y divide-separator",
        className
      )}
    >
      {children}
    </div>
  );
}

/** A row inside a `<Group rows>`. */
export function GroupRow({
  leading,
  title,
  subtitle,
  trailing,
  onClick,
  className,
}: {
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  const inner = (
    <>
      {leading && <span className="shrink-0 text-muted-foreground">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-callout text-foreground">{title}</span>
        {subtitle && <span className="mt-px block text-subhead text-muted-foreground">{subtitle}</span>}
      </span>
      {trailing && <span className="shrink-0 text-subhead tabular-nums text-muted-foreground">{trailing}</span>}
    </>
  );
  const cls = cn("flex w-full items-center gap-3 px-4 py-2.5 text-left", onClick && "transition-colors hover:bg-fill", className);
  return onClick ? (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/** A number with its label. `tone` colours only the value. */
export function Metric({
  label,
  value,
  detail,
  tone,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  detail?: React.ReactNode;
  tone?: "success" | "warning" | "destructive" | "primary";
  className?: string;
}) {
  const toneCls = { success: "text-success", warning: "text-warning", destructive: "text-destructive", primary: "text-primary" };
  return (
    <div className={cn("min-w-0", className)}>
      <p className="truncate text-subhead text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 truncate text-[22px] font-semibold leading-7 tracking-[-0.01em] tabular-nums", tone ? toneCls[tone] : "text-foreground")}>
        {value}
      </p>
      {detail && <p className="mt-0.5 text-subhead text-muted-foreground">{detail}</p>}
    </div>
  );
}

/** Metrics side by side in one box, divided by hairlines; wraps by pane width. */
export function MetricStrip({ children, className, tour }: { children: React.ReactNode; className?: string; tour?: string }) {
  return (
    <div
      data-tour={tour}
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden rounded-[12px] bg-separator ring-1 ring-separator @2xl:grid-cols-4 [&>*]:bg-card [&>*]:p-4",
        className
      )}
    >
      {children}
    </div>
  );
}

const noticeTone: Record<string, { icon: LucideIcon; cls: string; iconCls: string }> = {
  info: { icon: Info, cls: "bg-primary/[0.07]", iconCls: "text-primary" },
  success: { icon: CheckCircle2, cls: "bg-success-wash", iconCls: "text-success" },
  warning: { icon: AlertTriangle, cls: "bg-warning-wash", iconCls: "text-warning" },
  destructive: { icon: XCircle, cls: "bg-destructive-wash", iconCls: "text-destructive" },
};

/** A flat message line with an icon (never colour alone). */
export function Notice({
  tone = "info",
  title,
  children,
  action,
  icon,
  className,
  tour,
}: {
  tone?: "info" | "success" | "warning" | "destructive";
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  icon?: LucideIcon;
  className?: string;
  tour?: string;
}) {
  const t = noticeTone[tone];
  const Icon = icon ?? t.icon;
  return (
    <div data-tour={tour} className={cn("flex items-start gap-3 rounded-[10px] px-3.5 py-3", t.cls, className)}>
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", t.iconCls)} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-callout">
        {title && <p className="font-medium text-foreground">{title}</p>}
        {children && <div className={cn("text-muted-foreground", title && "mt-0.5")}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Centred placeholder for an empty pane or section. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  tour,
}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  tour?: string;
}) {
  return (
    <div data-tour={tour} className={cn("flex flex-col items-center justify-center gap-2 px-6 py-14 text-center", className)}>
      {Icon && <Icon className="mb-1 h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} aria-hidden="true" />}
      <p className="text-section text-foreground">{title}</p>
      {description && <p className="max-w-sm text-callout text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** A labelled form control. */
export function Field({
  label,
  hint,
  children,
  className,
  htmlFor,
  tour,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
  tour?: string;
}) {
  return (
    <div data-tour={tour} className={cn("min-w-0 space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-subhead font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint && <p className="text-subhead text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Tables: one style everywhere. Wrap in <Group> for the ring. */
export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className={cn("w-full border-collapse text-callout", className)}>{children}</table>
    </div>
  );
}
export function Th({ children, className, align }: { children?: React.ReactNode; className?: string; align?: "left" | "right" }) {
  return (
    <th
      className={cn(
        "whitespace-nowrap bg-background/60 px-3 py-2 text-subhead font-medium text-muted-foreground shadow-[inset_0_-0.5px_0_var(--separator)]",
        align === "right" ? "text-right" : "text-left",
        className
      )}
    >
      {children}
    </th>
  );
}
export function Td({ children, className, align }: { children?: React.ReactNode; className?: string; align?: "left" | "right" }) {
  return (
    <td
      className={cn(
        "px-3 py-2 align-middle text-foreground shadow-[inset_0_-0.5px_0_var(--separator)]",
        align === "right" && "text-right tabular-nums",
        className
      )}
    >
      {children}
    </td>
  );
}

/** A tiny bar for inline values (0..1). */
export function InlineBar({ value, className, tone = "primary" }: { value: number; className?: string; tone?: "primary" | "muted" }) {
  return (
    <span className={cn("block h-1.5 overflow-hidden rounded-full bg-fill-strong", className)}>
      <span
        className={cn("block h-full rounded-full", tone === "primary" ? "bg-primary" : "bg-muted-foreground/50")}
        style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }}
      />
    </span>
  );
}

/** The one style for native form controls inside panes (select, multi-select, textarea, input). */
export const controlCls =
  "w-full rounded-[9px] bg-fill px-2.5 text-callout text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50";

export const NativeSelect = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  function NativeSelect({ className, multiple, ...props }, ref) {
    return <select ref={ref} multiple={multiple} className={cn(controlCls, multiple ? "py-1.5" : "h-9", className)} {...props} />;
  }
);

export const TextArea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function TextArea({ className, ...props }, ref) {
    return <textarea ref={ref} className={cn(controlCls, "py-2", className)} {...props} />;
  }
);

export const TextInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function TextInput({ className, ...props }, ref) {
    return <input ref={ref} className={cn(controlCls, "h-9", className)} {...props} />;
  }
);

/** A pill-shaped status/label chip with a word (never colour alone). */
export function Tag({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: "neutral" | "primary" | "success" | "warning" | "destructive";
  className?: string;
}) {
  const map = {
    neutral: "bg-fill text-muted-foreground",
    primary: "bg-primary/10 text-primary",
    success: "bg-success-wash text-success",
    warning: "bg-warning-wash text-warning",
    destructive: "bg-destructive-wash text-destructive",
  } as const;
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium", map[tone], className)}>
      {children}
    </span>
  );
}

/** Monospaced code block in a group. */
export function CodeBlock({ code, className, maxHeight = "320px" }: { code: string; className?: string; maxHeight?: string }) {
  return (
    <pre
      className={cn("overflow-auto rounded-[12px] bg-background p-4 font-mono text-subhead leading-relaxed text-foreground ring-1 ring-separator", className)}
      style={{ maxHeight }}
    >
      <code>{code}</code>
    </pre>
  );
}
