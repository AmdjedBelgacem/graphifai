"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Ban, Check, Download, ListOrdered, Loader2, MousePointerClick, SkipForward, X } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { downloadFile } from "@/components/dashboard/competition/shared";
import { Button } from "@/components/ui/button";
import { useTutorialStore } from "@/stores/tutorialStore";
import { CHAPTERS } from "./chapters";
import {
  type Rect, type Refs, findTarget, inlineParts, onRoute, placeCard, resolveRoute, resolveTarget, stepNeeds, untilHolds,
} from "./engine";
import type { RefKind, Step } from "./types";

const PAD = 6;
const FIND_FOR_MS = 4000;

export interface RefsResponse extends Record<RefKind, string | null> {
  sample: Record<string, { id: string; name: string; status: string }>;
}

/** Polled every 3 s while a sample is being added or an item the step needs is missing, else every 15 s. */
export function useTutorialRefs(slug: string, enabled: boolean, waiting: boolean, needs: RefKind[] = []) {
  return useQuery({
    queryKey: ["tutorial-refs", slug],
    queryFn: () => apiClient.get<RefsResponse>(`/workspaces/${slug}/tutorial/refs`),
    enabled,
    refetchInterval: (query) => {
      if (!enabled) return false;
      const data = query.state.data;
      return waiting || needs.some((k) => !data?.[k]) ? 3000 : 15000;
    },
  });
}

export function saveProgress(body: { status?: "in_progress" | "done" | "skipped"; completed?: string[] }) {
  return apiClient.put("/auth/me/tutorial", { body }).catch(() => undefined);
}

export function Rich({ text }: { text: string }) {
  return (
    <>
      {inlineParts(text).map((p, i) =>
        p.kind === "bold" ? (
          <strong key={i} className="font-semibold text-foreground">{p.text}</strong>
        ) : p.kind === "code" ? (
          <code key={i} className="rounded bg-fill px-1 py-px font-mono text-[12px] text-foreground">{p.text}</code>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </>
  );
}

const NEED_TEXT: Record<RefKind, { title: string; text: string }> = {
  dataset: {
    title: "This step needs a dataset",
    text: "It opens an analysed dataset. Add the tutorial's sample file (2,400 made-up subscribers, a real upload you can delete later), or upload your own in the Data chapter.",
  },
  model: {
    title: "This step needs a trained model",
    text: "Train one in the “Train a model” chapter (about a minute with the sample data). If one is training now, this card clears by itself when it finishes.",
  },
  deployedModel: {
    title: "This step needs a deployed model",
    text: "The tour never deploys anything. Once someone with the Deploy permission deploys a model (Deploy on its page), this card clears by itself.",
  },
  batch: {
    title: "This step needs a finished batch prediction",
    text: "Run one in the “Predict in bulk” chapter. If one is running now, this card clears by itself when it finishes.",
  },
  competition: {
    title: "This step needs a finished competition",
    text: "These steps read a competition's results. If yours is still running (a few minutes), this card clears by itself when it's done; or skip ahead and replay them later from Tutorial → Competitions.",
  },
};

export const NEED_CHAPTER: Partial<Record<RefKind, string>> = {
  model: "train",
  deployedModel: "deploy",
  batch: "predictions",
  competition: "competitions",
};

export function TourRunner({ slug }: { slug: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const { chapterId, stepIndex, continuous, goTo, stop, finish, complete, start, setHub } = useTutorialStore();
  const chapter = CHAPTERS.find((c) => c.id === chapterId) ?? null;
  const step: Step | null = chapter?.steps[stepIndex] ?? null;
  const stepKey = chapter && step ? `${chapter.id}:${step.id}` : null;

  const needs = step ? stepNeeds(step) : [];
  const [waitingSample, setWaitingSample] = useState(false);
  const refsQuery = useTutorialRefs(slug, !!chapter, waitingSample, needs);
  const refs: Refs = useMemo(() => {
    const r: Refs = {};
    for (const k of ["dataset", "model", "deployedModel", "batch", "competition"] as RefKind[]) {
      r[k] = refsQuery.data?.[k] ?? null;
    }
    return r;
  }, [refsQuery.data]);
  const missingRefs = refsQuery.isLoading ? [] : needs.filter((k) => !refs[k]);
  /** How many steps from this one on need the first missing item (they'd each show the same card). */
  const skipPast = useMemo(() => {
    if (!chapter || missingRefs.length === 0) return 0;
    let n = 0;
    while (stepIndex + n < chapter.steps.length && stepNeeds(chapter.steps[stepIndex + n]).includes(missingRefs[0])) n++;
    return n;
  }, [chapter, stepIndex, missingRefs]);
  const resolved = step?.route ? resolveRoute(step.route, slug, refs) : null;
  const target = resolveTarget(step?.target, refs);
  const offRoute = !!resolved && !onRoute(pathname, resolved);

  // ── step entry: open its page once, prepare the inspector ─────────────────────────────
  const entered = useRef<string | null>(null);
  const [enteredAt, setEnteredAt] = useState(0);
  const [tabReady, setTabReady] = useState<string | null>(null);
  useEffect(() => {
    if (!stepKey || !step || refsQuery.isLoading) return;
    if (entered.current === stepKey) return;
    if (missingRefs.length) return;
    entered.current = stepKey;
    setEnteredAt(Date.now());
    if (resolved && !onRoute(pathname, resolved)) router.push(resolved);
    if (step.prepare === "open-inspector" && window.innerWidth < 1600) {
      setTimeout(() => window.dispatchEvent(new CustomEvent("graphifai:inspector", { detail: { open: true } })), 350);
    }
    if (step.prepare === "close-inspector") {
      window.dispatchEvent(new CustomEvent("graphifai:inspector", { detail: { open: false } }));
    }
    if (step.selectTab) {
      // The tab may render a moment after the page: try for a few seconds.
      const tab = step.selectTab;
      const key = stepKey;
      let tries = 0;
      const id = setInterval(() => {
        const el = findTarget(`tab:${tab}`);
        if (el && el.getAttribute("aria-selected") !== "true") el.click();
        if ((el && el.getAttribute("aria-selected") === "true") || ++tries > 20) {
          clearInterval(id);
          setTabReady(key);
        }
      }, 200);
    } else setTabReady(stepKey);
  }, [stepKey, step, resolved, pathname, router, refsQuery.isLoading, missingRefs.length]);

  // ── the target: tracked every frame (panes scroll, layouts animate) ────────────────────
  const [hole, setHole] = useState<Rect | null>(null);
  const [searching, setSearching] = useState(true);
  const [notFound, setNotFound] = useState<string | null>(null); // the step whose target wasn't found
  const scrolled = useRef<string | null>(null);
  useEffect(() => {
    setHole(null);
    setSearching(!!target);
    if (!target) return;
    let frame = 0;
    const started = Date.now();
    const tick = () => {
      const el = findTarget(target);
      if (el) {
        if (scrolled.current !== stepKey) {
          scrolled.current = stepKey;
          el.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
        const r = el.getBoundingClientRect();
        setHole((h) => {
          const n = { top: r.top - PAD, left: r.left - PAD, width: r.width + 2 * PAD, height: r.height + 2 * PAD };
          return h && Math.abs(h.top - n.top) < 0.5 && Math.abs(h.left - n.left) < 0.5 && Math.abs(h.width - n.width) < 0.5 &&
            Math.abs(h.height - n.height) < 0.5 ? h : n;
        });
        setSearching(false);
      } else {
        setHole(null);
        if (Date.now() - started > FIND_FOR_MS) {
          setSearching(false);
          setNotFound(stepKey);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [stepKey, target, enteredAt]);

  // ── moving on ─────────────────────────────────────────────────────────────────────────
  const endChapter = useCallback(
    (done: boolean) => {
      if (!chapter) return;
      window.dispatchEvent(new CustomEvent("graphifai:inspector", { detail: { open: false } }));
      const store = useTutorialStore.getState();
      if (done) complete(chapter.id);
      const completed = done ? Array.from(new Set([...store.completed, chapter.id])) : store.completed;
      const nextChapter = continuous
        ? CHAPTERS.slice(CHAPTERS.findIndex((c) => c.id === chapter.id) + 1).find((c) => !completed.includes(c.id))
        : undefined;
      const all = CHAPTERS.every((c) => completed.includes(c.id));
      saveProgress({ completed, status: all ? "done" : "in_progress" });
      if (nextChapter) {
        toast.success(`${done ? "Done" : "Skipped"}: ${chapter.title}. Next: ${nextChapter.title}`);
        start(nextChapter.id, { continuous: true });
      } else {
        finish();
        if (all) toast.success("You've seen every chapter. Replay any of them from Tutorial in the sidebar.");
        else {
          toast.success(`${done ? "Chapter done" : "Chapter skipped"}: ${chapter.title}`);
          setHub(true);
        }
      }
    },
    [chapter, continuous, complete, start, finish, setHub]
  );

  const direction = useRef<1 | -1>(1);
  const next = useCallback(() => {
    if (!chapter) return;
    direction.current = 1;
    if (stepIndex + 1 < chapter.steps.length) goTo(stepIndex + 1);
    else endChapter(true);
  }, [chapter, stepIndex, goTo, endChapter]);
  const back = useCallback(() => {
    if (stepIndex > 0) {
      direction.current = -1;
      goTo(stepIndex - 1);
    }
  }, [stepIndex, goTo]);

  // "do" steps finish on their result. One that is already done when it opens (you're on that page, the
  // tab is already open) stays, so its text is read, and offers Next instead.
  // "Settled" = its page is open, its tab chosen, its target found (or given up on): only then is "already
  // done" decided, or `selected` / `exists` would see the page before it rendered.
  const [alreadyDone, setAlreadyDone] = useState<string | null>(null);
  const checkedAtEntry = useRef<string | null>(null);
  const settled =
    !!stepKey && !refsQuery.isLoading && missingRefs.length === 0 && !offRoute && tabReady === stepKey &&
    (!target || !searching);
  useEffect(() => {
    if (!step || step.mode !== "do" || !step.until || missingRefs.length) return;
    if (checkedAtEntry.current !== stepKey) {
      if (!settled) return;
      checkedAtEntry.current = stepKey;
      if (untilHolds(step.until, { pathname, slug, refs })) {
        setAlreadyDone(stepKey);
        return;
      }
    }
    if (alreadyDone === stepKey) return;
    // A text field counts once the typing has paused (1.2 s), so the card doesn't move away mid-word.
    let typedSince = 0;
    let typed = "";
    const id = setInterval(() => {
      if (!untilHolds(step.until!, { pathname: window.location.pathname, slug, refs })) {
        typedSince = 0;
        return;
      }
      const active = document.activeElement;
      if ("value" in step.until! && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) &&
          active.type !== "checkbox" && active.type !== "radio") {
        if (active.value !== typed || !typedSince) {
          typed = active.value;
          typedSince = Date.now();
        }
        if (Date.now() - typedSince < 1200) return;
      }
      clearInterval(id);
      setTimeout(next, 450);
    }, 250);
    return () => clearInterval(id);
  }, [stepKey, step, pathname, slug, refs, next, settled, alreadyDone, missingRefs.length]);

  // Optional steps about something this page doesn't have pass by themselves (backwards when going back).
  useEffect(() => {
    if (!step?.optional || notFound !== stepKey || hole || missingRefs.length || offRoute) return;
    if (direction.current === -1 && stepIndex > 0) back();
    else next();
  }, [stepKey, step, notFound, hole, missingRefs.length, offRoute, stepIndex, back, next]);

  // …or, without `until`, on a click of the target.
  useEffect(() => {
    if (!step || step.mode !== "do" || step.until || step.blocked || !target) return;
    const onClick = (e: MouseEvent) => {
      const el = findTarget(target);
      if (el && e.target instanceof Node && el.contains(e.target)) setTimeout(next, 200);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [stepKey, step, target, next]);

  // Keyboard: Esc closes (resume later), → / ← move through reading steps.
  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input,textarea,select,[contenteditable=true]");
      if (e.key === "Escape" && !typing && !document.querySelector('[role="dialog"]:not([aria-label^="Tutorial"])')) {
        stop();
        toast("Tutorial paused. Resume it from Tutorial in the sidebar.");
      } else if (!typing && (e.key === "ArrowRight" || e.key === "Enter") && (step.mode ?? "read") === "read") {
        e.preventDefault();
        next();
      } else if (!typing && e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, next, back, stop]);

  // ── the sample files ──────────────────────────────────────────────────────────────────
  const addSample = useMutation({
    mutationFn: (kind: "churn" | "competition") =>
      apiClient.post<{ created: string[] }>(`/workspaces/${slug}/tutorial/sample`, { body: { kind } }),
    onSuccess: (res) => {
      setWaitingSample(true);
      queryClient.invalidateQueries({ queryKey: ["datasets", slug] });
      queryClient.invalidateQueries({ queryKey: ["tutorial-refs", slug] });
      toast.success(res.created.length ? "Sample added. It's being analysed: about ten seconds." : "The sample is already here.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  useEffect(() => {
    if (waitingSample && missingRefs.length === 0) setWaitingSample(false);
  }, [waitingSample, missingRefs.length]);

  // ── layout of the card ────────────────────────────────────────────────────────────────
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState({ width: 380, height: 260 });
  const [view, setView] = useState(() =>
    typeof window === "undefined" ? { width: 1280, height: 800 } : { width: window.innerWidth, height: window.innerHeight }
  );
  useLayoutEffect(() => {
    const update = () => setView({ width: window.innerWidth, height: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  useLayoutEffect(() => {
    if (!cardRef.current) return;
    const ro = new ResizeObserver(([e]) => {
      const box = e.target.getBoundingClientRect();
      setCardSize((s) => (Math.abs(s.width - box.width) < 1 && Math.abs(s.height - box.height) < 1 ? s : { width: box.width, height: box.height }));
    });
    ro.observe(cardRef.current);
    return () => ro.disconnect();
  });

  if (!chapter || !step) return null;

  const missingTarget = !!step.target && !hole && !searching;
  const done = alreadyDone === stepKey;
  const mode = done ? "read" : step.mode ?? "read";
  const phone = view.width < 640;
  const shownHole = missingRefs.length ? null : hole;
  const pos = phone
    ? { top: view.height - cardSize.height - 10, left: 8 }
    : placeCard(shownHole, cardSize, view, step.placement);
  const last = stepIndex === chapter.steps.length - 1;
  const lacksPermission = !!step.permission && !hasPermission(step.permission);

  const forwardWheel = (e: React.WheelEvent) => {
    const els = document.elementsFromPoint(e.clientX, e.clientY);
    for (const el of els) {
      if ((el as HTMLElement).closest?.("[data-tour-overlay]")) continue;
      let node: HTMLElement | null = el as HTMLElement;
      while (node && node !== document.body) {
        const style = window.getComputedStyle(node);
        if (/(auto|scroll)/.test(style.overflowY + style.overflowX) &&
            (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth)) {
          node.scrollBy({ top: e.deltaY, left: e.deltaX });
          return;
        }
        node = node.parentElement;
      }
      return;
    }
  };

  const Icon = chapter.icon;
  const dim = "fixed bg-black/45 transition-[top,left,width,height] duration-200 ease-out dark:bg-black/60";

  return createPortal(
    <div data-tour-overlay className="pointer-events-none fixed inset-0 z-[300]" aria-live="polite">
      {shownHole ? (
        <>
          <div onWheel={forwardWheel} className={cn(dim, "pointer-events-auto")} style={{ top: 0, left: 0, width: "100%", height: Math.max(0, shownHole.top) }} />
          <div onWheel={forwardWheel} className={cn(dim, "pointer-events-auto")} style={{ top: shownHole.top + shownHole.height, left: 0, width: "100%", bottom: 0, height: Math.max(0, view.height - shownHole.top - shownHole.height) }} />
          <div onWheel={forwardWheel} className={cn(dim, "pointer-events-auto")} style={{ top: shownHole.top, left: 0, width: Math.max(0, shownHole.left), height: shownHole.height }} />
          <div onWheel={forwardWheel} className={cn(dim, "pointer-events-auto")} style={{ top: shownHole.top, left: shownHole.left + shownHole.width, width: Math.max(0, view.width - shownHole.left - shownHole.width), height: shownHole.height }} />
          <div
            data-tour-hole
            className={cn(
              "fixed rounded-[12px] ring-[3px] transition-[top,left,width,height] duration-200 ease-out",
              step.blocked ? "ring-white/70" : "ring-primary",
              mode === "do" && !step.blocked && "animate-pulse"
            )}
            style={{ top: shownHole.top, left: shownHole.left, width: shownHole.width, height: shownHole.height }}
          />
          {(step.blocked || mode !== "do") && (
            // Read steps only show: nothing under the highlight can be clicked (no stray Delete or Deploy).
            <div
              data-tour-cover
              className={cn("pointer-events-auto fixed", step.blocked && "cursor-not-allowed")}
              style={{ top: shownHole.top, left: shownHole.left, width: shownHole.width, height: shownHole.height }}
              title={step.blocked ? "Shown only: this isn't used during the tutorial" : undefined}
              onWheel={forwardWheel}
            />
          )}
        </>
      ) : (
        <div onWheel={forwardWheel} className="pointer-events-auto fixed inset-0 bg-black/45 dark:bg-black/60" />
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-label={`Tutorial: ${step.title}`}
        className={cn(
          "pointer-events-auto fixed flex max-h-[min(78vh,640px)] flex-col overflow-hidden rounded-[18px] bg-popover text-popover-foreground shadow-2xl ring-1 ring-black/[0.06] transition-[top,left] duration-200 ease-out dark:ring-white/10",
          phone ? "w-[calc(100vw-16px)]" : "w-[380px]"
        )}
        style={{ top: Math.max(8, pos.top), left: pos.left }}
      >
        <div className="flex items-center gap-2 px-4 pt-3.5">
          <span className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-primary/10 text-primary">
            <Icon className="h-3.5 w-3.5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1 truncate text-subhead text-muted-foreground">
            {chapter.title} · Step {stepIndex + 1} of {chapter.steps.length}
          </span>
          <button
            onClick={() => {
              stop();
              toast("Tutorial paused. Resume it from Tutorial in the sidebar.");
            }}
            className="rounded-full p-1 text-muted-foreground hover:bg-fill hover:text-foreground"
            aria-label="Close the tutorial (Esc); resume it later"
            title="Close (Esc). Resume later from Tutorial in the sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mx-4 mt-2 h-[3px] overflow-hidden rounded-full bg-fill">
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${((stepIndex + 1) / chapter.steps.length) * 100}%` }} />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-1 pt-3">
          <h2 className="text-section text-foreground">{step.title}</h2>
          {missingRefs.length > 0 ? (
            <NeedsBlock
              kinds={missingRefs}
              waiting={waitingSample || addSample.isPending}
              canUpload={hasPermission("upload_data")}
              onSample={(kind) => addSample.mutate(kind)}
              onChapter={(id) => start(id, { continuous: false })}
              currentChapter={chapter.id}
              skipCount={skipPast}
              onSkip={() => {
                direction.current = 1;
                if (stepIndex + skipPast < chapter.steps.length) goTo(stepIndex + skipPast);
                else endChapter(false);
              }}
            />
          ) : (
            <>
              <div className="mt-1.5 space-y-2 text-callout text-muted-foreground">
                {step.body.map((p, i) => (
                  <p key={i}><Rich text={p} /></p>
                ))}
              </div>
              {step.bullets && (
                <ul className="mt-2 space-y-1.5 text-callout text-muted-foreground">
                  {step.bullets.map((b, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" aria-hidden />
                      <span><Rich text={b} /></span>
                    </li>
                  ))}
                </ul>
              )}
              {step.tip && (
                <p className="mt-3 rounded-[10px] bg-fill px-3 py-2 text-subhead text-muted-foreground">
                  <span className="font-semibold text-foreground">Tip </span>
                  <Rich text={step.tip} />
                </p>
              )}
              {step.fill && !missingTarget && (
                <Button size="sm" variant="secondary" className="mt-3" onClick={() => fillTarget(resolveTarget(step.target, refs), step.fill!.text)}>
                  {step.fill.label}
                </Button>
              )}
              {step.offerSample && hasPermission("upload_data") && (
                <SampleOffer kind={step.offerSample} slug={slug} busy={addSample.isPending} onAdd={(k) => addSample.mutate(k)} />
              )}
              {(missingTarget || lacksPermission) && (
                <p data-tour-missing className="mt-3 flex gap-2 rounded-[10px] bg-warning-wash px-3 py-2 text-subhead text-foreground">
                  <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
                  <span>
                    {step.missing ??
                      (lacksPermission
                        ? "Your role can't use this, so it isn't shown to you. It's described here so you know it exists."
                        : "This isn't on screen right now: it depends on your role, the window size or the data. Read on, then press Next.")}
                  </span>
                </p>
              )}
              {offRoute && mode === "do" && resolved && (
                <p className="mt-3 text-subhead text-muted-foreground">
                  You left this step&apos;s page.{" "}
                  <button className="font-medium text-link hover:underline" onClick={() => router.push(resolved)}>
                    Go back
                  </button>
                </p>
              )}
              {done && (
                <p className="mt-3 flex items-center gap-2 text-subhead font-medium text-success">
                  <Check className="h-4 w-4" aria-hidden />
                  ThatAlready done: you&apos;re there. Press Next.apos;s already done here. Press Next.
                </p>
              )}
              {mode === "do" && !missingTarget && !lacksPermission && !step.blocked && (
                <p className="mt-3 flex items-center gap-2 text-subhead font-medium text-primary">
                  <MousePointerClick className="h-4 w-4" aria-hidden />
                  Your turn: do it on the highlighted part.
                </p>
              )}
              {step.target && searching && !hole && (
                <p className="mt-3 flex items-center gap-2 text-subhead text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Finding it on the page…
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 px-3 pb-3 pt-2">
          <Button size="sm" variant="ghost" onClick={back} disabled={stepIndex === 0} aria-label="Previous step">
            <ArrowLeft className="h-3.5 w-3.5" />
          </Button>
          <TourMenu
            onChapters={() => {
              stop();
              setHub(true);
            }}
            onSkipChapter={() => endChapter(false)}
            onSkipAll={() => {
              finish();
              saveProgress({ status: "skipped" });
              toast("Tutorial skipped. Open it any time from Tutorial in the sidebar.");
            }}
          />
          <div className="flex-1" />
          {mode === "do" && !missingTarget && !lacksPermission && !step.blocked && missingRefs.length === 0 ? (
            <Button size="sm" variant="ghost" onClick={next} title="Move on without doing it">
              Skip this step
            </Button>
          ) : missingRefs.length > 0 ? (
            <Button size="sm" variant="secondary" onClick={next}>
              Skip this step
            </Button>
          ) : (
            <Button size="sm" variant="primary" onClick={next} autoFocus>
              {last ? "Finish chapter" : "Next"}
              {!last && <ArrowRight className="h-3.5 w-3.5" />}
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

function TourMenu({ onChapters, onSkipChapter, onSkipAll }: { onChapters: () => void; onSkipChapter: () => void; onSkipAll: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
        <SkipForward className="h-3.5 w-3.5" />
        Skip
      </Button>
      {open && (
        <div role="menu" className="absolute bottom-full left-0 mb-1.5 w-56 overflow-hidden rounded-[12px] bg-popover p-1 shadow-xl ring-1 ring-black/[0.08] dark:ring-white/10">
          {[
            { label: "Skip this chapter", hint: "Go on with the next one", run: onSkipChapter, icon: SkipForward },
            { label: "All chapters", hint: "Pick another chapter", run: onChapters, icon: ListOrdered },
            { label: "Skip the whole tutorial", hint: "Reopen it from the sidebar", run: onSkipAll, icon: X },
          ].map((item) => (
            <button
              key={item.label}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.run();
              }}
              className="flex w-full items-start gap-2.5 rounded-[8px] px-2.5 py-2 text-left hover:bg-fill"
            >
              <item.icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span>
                <span className="block text-callout text-foreground">{item.label}</span>
                <span className="block text-subhead text-muted-foreground">{item.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Types text into a field the way a person would, so React's onChange sees it. */
function fillTarget(target: string | undefined, text: string) {
  const el = findTarget(target);
  const field =
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
      ? el
      : el?.querySelector<HTMLInputElement | HTMLTextAreaElement>("textarea,input") ?? null;
  if (!field) return;
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.focus();
}

function NeedsBlock({
  kinds, waiting, canUpload, onSample, onChapter, currentChapter, skipCount, onSkip,
}: {
  kinds: RefKind[];
  waiting: boolean;
  canUpload: boolean;
  onSample: (kind: "churn") => void;
  onChapter: (id: string) => void;
  currentChapter: string;
  /** This step and the ones right after it that need the same item. */
  skipCount: number;
  onSkip: () => void;
}) {
  const kind = kinds[0];
  const need = NEED_TEXT[kind];
  const sample = kind === "dataset" ? "churn" : null;
  const chapterId = NEED_CHAPTER[kind];
  return (
    <div className="mt-1.5 space-y-3">
      <p className="text-callout font-medium text-foreground">{need.title}</p>
      <p className="text-callout text-muted-foreground">{need.text}</p>
      {sample && canUpload && (
        <Button size="sm" variant="primary" onClick={() => onSample(sample)} disabled={waiting}>
          {waiting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {waiting ? "Adding and analysing…" : "Add the sample file"}
        </Button>
      )}
      {sample && !canUpload && (
        <p className="text-subhead text-muted-foreground">Your role can&apos;t upload data; ask an admin or modeler to add a dataset.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {chapterId && chapterId !== currentChapter && (
          <Button size="sm" variant="secondary" onClick={() => onChapter(chapterId)}>
            Open that chapter
          </Button>
        )}
        {skipCount > 1 && (
          <Button size="sm" variant="secondary" onClick={onSkip}>
            <SkipForward className="h-3.5 w-3.5" />
            Skip the {skipCount} steps that need it
          </Button>
        )}
      </div>
      {waiting && <p className="text-subhead text-muted-foreground">This step opens by itself when it&apos;s ready.</p>}
    </div>
  );
}

function SampleOffer({
  kind, slug, busy, onAdd,
}: {
  kind: "churn" | "newRows" | "competition";
  slug: string;
  busy: boolean;
  onAdd: (kind: "churn" | "competition") => void;
}) {
  const { data } = useTutorialRefs(slug, true, false);
  const [downloading, setDownloading] = useState(false);
  if (kind === "newRows") {
    return (
      <div className="mt-3">
        <Button
          size="sm"
          variant="soft"
          disabled={downloading}
          onClick={async () => {
            setDownloading(true);
            try {
              await downloadFile(`/workspaces/${slug}/tutorial/sample-file?kind=new_rows`, "tutorial_new_subscribers.csv");
              toast.success("Saved tutorial_new_subscribers.csv to your downloads.");
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setDownloading(false);
            }
          }}
        >
          {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          Download the sample file (300 rows)
        </Button>
      </div>
    );
  }
  const keys = kind === "competition" ? ["competition_train", "competition_test", "competition_sample"] : ["churn"];
  const have = keys.every((k) => data?.sample?.[k]);
  const ready = keys.every((k) => data?.sample?.[k]?.status === "completed");
  const label = kind === "competition" ? "Add the contest's three sample files" : "Add the sample dataset";
  return (
    <div className="mt-3">
      {have ? (
        <p className="text-subhead text-success">
          The tutorial&apos;s sample {kind === "competition" ? "files are" : "file is"} in this workspace
          {ready ? "." : ", being analysed (a few seconds)."}
        </p>
      ) : (
        <Button size="sm" variant="soft" onClick={() => onAdd(kind)} disabled={busy}>
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {label}
        </Button>
      )}
    </div>
  );
}
