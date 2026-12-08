"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, GraduationCap, Play, RotateCcw, X } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useTutorialStore } from "@/stores/tutorialStore";
import { CHAPTERS } from "./chapters";
import { TourRunner, saveProgress } from "./TourRunner";

interface Progress {
  status: "in_progress" | "done" | "skipped" | null;
  completed: string[];
}

const TOTAL_MINUTES = CHAPTERS.reduce((n, c) => n + c.minutes, 0);
const TOTAL_STEPS = CHAPTERS.reduce((n, c) => n + c.steps.length, 0);

/** The tutorial in a workspace: the tour itself, the chapter list and the first-visit welcome. */
export function TutorialRoot({ slug }: { slug: string }) {
  const { chapterId, hubOpen, welcomeOpen, setWelcome, completed } = useTutorialStore();
  const { data: progress } = useQuery({
    queryKey: ["tutorial-progress"],
    queryFn: () => apiClient.get<Progress>("/auth/me/tutorial"),
    staleTime: Infinity,
  });

  // First visit on this account: offer the tour once. Chapters done on another device count too.
  useEffect(() => {
    if (!progress) return;
    const store = useTutorialStore.getState();
    if (progress.completed?.length) {
      const merged = Array.from(new Set([...store.completed, ...progress.completed]));
      if (merged.length !== store.completed.length) useTutorialStore.setState({ completed: merged });
    }
    if (progress.status == null && !store.chapterId && !store.paused) setWelcome(true);
  }, [progress, setWelcome]);

  return (
    <>
      {chapterId && <TourRunner slug={slug} />}
      {!chapterId && welcomeOpen && <Welcome />}
      {!chapterId && hubOpen && <Hub completed={completed} />}
    </>
  );
}

function Sheet({ children, onClose, label, wide }: { children: React.ReactNode; onClose: () => void; label: string; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[250] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px] dark:bg-black/55" onClick={onClose} />
      <div
        role="dialog"
        aria-label={label}
        className={cn(
          "relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[22px] bg-popover shadow-2xl ring-1 ring-black/[0.06] sm:mx-4 sm:rounded-[22px] dark:ring-white/10",
          wide ? "sm:max-w-2xl" : "sm:max-w-md"
        )}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

function Welcome() {
  const { setWelcome, setHub, start } = useTutorialStore();
  const queryClient = useQueryClient();
  const dismiss = (status: "skipped" | "in_progress") => {
    setWelcome(false);
    saveProgress({ status }).then(() => queryClient.invalidateQueries({ queryKey: ["tutorial-progress"] }));
  };
  return (
    <Sheet label="Welcome to the tutorial" onClose={() => dismiss("skipped")}>
      <div className="px-6 pb-2 pt-6">
        <span className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-primary/10 text-primary">
          <GraduationCap className="h-6 w-6" aria-hidden />
        </span>
        <h2 className="mt-4 text-pane-title text-foreground">Learn Graphifai by using it</h2>
        <p className="mt-2 text-callout text-muted-foreground">
          A guided tour of every part of the app: you click the real buttons on your own workspace, and each step
          explains what you&apos;re looking at and why it matters. {CHAPTERS.length} chapters, {TOTAL_STEPS} steps, about{" "}
          {TOTAL_MINUTES} minutes in all.
        </p>
        <ul className="mt-3 space-y-1.5 text-subhead text-muted-foreground">
          <li>• Skip any step, any chapter, or all of it. Esc pauses; you resume where you stopped.</li>
          <li>• It can add a small made-up sample dataset so you have something to follow along with.</li>
          <li>• Nothing gets deleted, deployed, sent or submitted during the tour: those buttons are only shown.</li>
        </ul>
      </div>
      <div className="flex flex-col gap-2 p-6 pt-4 sm:flex-row-reverse sm:flex-wrap sm:justify-start">
        <Button
          variant="primary"
          onClick={() => {
            dismiss("in_progress");
            start(CHAPTERS[0].id, { continuous: true });
          }}
        >
          <Play className="h-4 w-4" />
          Take the whole tour
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            dismiss("in_progress");
            setHub(true);
          }}
        >
          Choose a chapter
        </Button>
        <Button variant="ghost" onClick={() => dismiss("skipped")}>
          Skip everything
        </Button>
      </div>
      <p className="px-6 pb-5 text-center text-subhead text-muted-foreground sm:text-left">
        You can open it again any time: Tutorial in the sidebar, or ⌘K → “Tutorial”.
      </p>
    </Sheet>
  );
}

function Hub({ completed }: { completed: string[] }) {
  const { setHub, start, paused, reset } = useTutorialStore();
  const queryClient = useQueryClient();
  const pausedChapter = paused ? CHAPTERS.find((c) => c.id === paused.chapterId) : null;
  const firstOpen = CHAPTERS.find((c) => !completed.includes(c.id));
  const done = completed.filter((id) => CHAPTERS.some((c) => c.id === id)).length;

  return (
    <Sheet label="Tutorial chapters" onClose={() => setHub(false)} wide>
      <div className="flex items-start gap-3 px-6 pb-3 pt-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-pane-title text-foreground">Tutorial</h2>
          <p className="mt-1 text-subhead text-muted-foreground">
            {done} of {CHAPTERS.length} chapters done · about {TOTAL_MINUTES} minutes in all. Every chapter can be
            replayed or skipped.
          </p>
        </div>
        <button onClick={() => setHub(false)} className="rounded-full p-1.5 text-muted-foreground hover:bg-fill" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex flex-wrap gap-2 px-6 pb-4">
        {pausedChapter && paused && (
          <Button size="sm" variant="primary" onClick={() => start(pausedChapter.id, { stepIndex: paused.stepIndex })}>
            <Play className="h-3.5 w-3.5" />
            Resume “{pausedChapter.title}” at step {paused.stepIndex + 1}
          </Button>
        )}
        {firstOpen && (
          <Button size="sm" variant={pausedChapter ? "secondary" : "primary"} onClick={() => start(firstOpen.id, { continuous: true })}>
            <Play className="h-3.5 w-3.5" />
            {done ? "Continue the whole tour" : "Take the whole tour"}
          </Button>
        )}
        {done > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              reset();
              saveProgress({ status: "in_progress", completed: [] }).then(() =>
                queryClient.invalidateQueries({ queryKey: ["tutorial-progress"] })
              );
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Start over
          </Button>
        )}
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {CHAPTERS.map((c, i) => {
          const isDone = completed.includes(c.id);
          return (
            <li key={c.id}>
              <button
                onClick={() => start(c.id, { continuous: false })}
                className="group flex w-full items-start gap-3 rounded-[12px] px-3 py-2.5 text-left hover:bg-fill"
                data-tour-chapter={c.id}
              >
                <span
                  className={cn(
                    "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]",
                    isDone ? "bg-success-wash text-success" : "bg-primary/10 text-primary"
                  )}
                >
                  {isDone ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <c.icon className="h-4 w-4" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="text-callout font-medium text-foreground">
                      {i + 1}. {c.title}
                    </span>
                    {isDone && <span className="text-subhead text-success">Done</span>}
                  </span>
                  <span className="mt-0.5 block text-subhead text-muted-foreground">{c.summary}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 pt-0.5 text-subhead tabular-nums text-muted-foreground">
                  <Clock className="h-3.5 w-3.5" aria-hidden />
                  {c.minutes} min · {c.steps.length} steps
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="hairline-t flex items-center justify-between gap-3 px-6 py-3">
        <p className="text-subhead text-muted-foreground">Esc pauses a chapter; you resume where you left it.</p>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setHub(false);
            saveProgress({ status: "skipped" }).then(() => queryClient.invalidateQueries({ queryKey: ["tutorial-progress"] }));
          }}
        >
          Not now
        </Button>
      </div>
    </Sheet>
  );
}
