"use client";

import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, PanelRight, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The working area. A header (back link below 1024 px, title, facts, actions,
 * then optional tabs) over its own scrolling body. Pages that have facts about
 * the selected item pass an `inspector`: docked on the right from 1600 px,
 * otherwise a slide-over opened from the header's inspector button.
 *
 * The body is a size container: content inside switches layout with `@md:` …
 * `@4xl:` (the pane's width), never with viewport breakpoints.
 */
export function MainPane({
  title,
  meta,
  back,
  backAlways,
  actions,
  tabs,
  inspector,
  inspectorLabel = "Info",
  children,
  bodyClassName,
  flush,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  /** A link (`href`) or, for state-driven drill-down such as Compare, a button (`onClick`). */
  back?: { href?: string; onClick?: () => void; label: string };
  /** Show the back link at every width (task pages such as What-If). */
  backAlways?: boolean;
  actions?: React.ReactNode;
  tabs?: React.ReactNode;
  inspector?: React.ReactNode;
  inspectorLabel?: string;
  children: React.ReactNode;
  bodyClassName?: string;
  /** No body padding (full-bleed tables, chat). */
  flush?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  // The tutorial opens / closes the slide-over inspector to point inside it (components/tutorial).
  React.useEffect(() => {
    const onTour = (e: Event) => setOpen(!!(e as CustomEvent<{ open: boolean }>).detail?.open);
    window.addEventListener("graphifai:inspector", onTour);
    return () => window.removeEventListener("graphifai:inspector", onTour);
  }, []);
  return (
    <section data-tour="main-pane" className="flex h-full min-h-0 min-w-0 flex-1 bg-card">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header data-tour="pane-header" className="shrink-0 px-5 pt-4 md:px-7 md:pt-5 hairline-b">
          {back &&
            (() => {
              const cls = cn(
                "-ml-1 mb-1.5 inline-flex items-center gap-0.5 text-callout text-link hover:underline",
                !backAlways && "lg:hidden"
              );
              const inner = (
                <>
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  {back.label}
                </>
              );
              return back.href ? (
                <Link href={back.href} className={cls}>{inner}</Link>
              ) : (
                <button type="button" onClick={back.onClick} className={cls}>{inner}</button>
              );
            })()}
          <div className="flex flex-wrap items-start gap-x-4 gap-y-3 pb-4">
            <div className="min-w-0 flex-1 basis-64">
              <h1 className="text-pane-title text-foreground">{title}</h1>
              {meta && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-subhead text-muted-foreground">{meta}</div>}
            </div>
            {(actions || inspector) && (
              <div data-tour="pane-actions" className="flex shrink-0 flex-wrap items-center gap-2">
                {actions}
                {inspector && (
                  <button
                    type="button"
                    onClick={() => setOpen(true)}
                    data-tour="inspector-button"
                    className="flex h-7 items-center gap-1.5 rounded-full px-2.5 text-subhead text-muted-foreground transition-colors hover:bg-fill hover:text-foreground insp:hidden"
                    aria-label={`Show ${inspectorLabel.toLowerCase()}`}
                  >
                    <PanelRight className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">{inspectorLabel}</span>
                  </button>
                )}
              </div>
            )}
          </div>
          {tabs && <div data-tour="pane-tabs" className="-mt-1 pb-3">{tabs}</div>}
        </header>
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 32 }}
          className="@container min-h-0 flex-1 overflow-y-auto"
        >
          <div className={cn("[&>[role=tabpanel]]:mt-0", !flush && "flex flex-col gap-8 px-5 pt-5 pb-28 md:px-7 md:pt-6 md:pb-12", flush && "flex h-full flex-col", bodyClassName)}>
            {children}
          </div>
        </motion.div>
      </div>

      {inspector && (
        <aside
          data-tour="inspector"
          className="hidden h-full w-[300px] shrink-0 flex-col overflow-y-auto bg-background shadow-[inset_0.5px_0_0_var(--separator)] insp:flex"
          aria-label={inspectorLabel}
        >
          {inspector}
        </aside>
      )}

      <AnimatePresence>
        {inspector && open && (
          <motion.div className="fixed inset-0 z-50 insp:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button type="button" className="absolute inset-0 bg-black/25" aria-label="Close" onClick={() => setOpen(false)} />
            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
              data-tour="inspector"
              className="absolute inset-y-0 right-0 flex w-[min(340px,92vw)] flex-col overflow-y-auto bg-background shadow-2xl"
              aria-label={inspectorLabel}
            >
              <div className="flex h-12 shrink-0 items-center justify-between px-4 hairline-b">
                <span className="text-section">{inspectorLabel}</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-fill"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {inspector}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

/** One block of the inspector. */
export function InspectorSection({
  title,
  action,
  children,
  tour,
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  /** A `data-tour` id for the tutorial. */
  tour?: string;
}) {
  return (
    <div data-tour={tour} className="px-4 py-4 hairline-b last:shadow-none">
      {(title || action) && (
        <div className="mb-2.5 flex items-center justify-between gap-2">
          {title && <h2 className="text-subhead font-semibold text-foreground">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

/** Label / value rows, as in a Finder "Get Info" window. */
export function Properties({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] gap-x-3 gap-y-2 text-subhead">
      {items.map((it) => (
        <React.Fragment key={it.label}>
          <dt className="truncate text-muted-foreground">{it.label}</dt>
          <dd className="min-w-0 break-words text-foreground">{it.value ?? "—"}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
