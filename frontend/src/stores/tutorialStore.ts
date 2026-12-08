import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Where the person is in the tutorial. Kept in localStorage so a refresh or a route change resumes the step;
 *  whether they finished or skipped it is also saved on their account (PUT /auth/me/tutorial). */
interface TutorialState {
  /** The chapter being played, or null when the tour is closed. */
  chapterId: string | null;
  stepIndex: number;
  /** Play the following chapters after this one ("Take the whole tour"). */
  continuous: boolean;
  /** Items the steps point at (the sample dataset, the model trained during the tour…), by kind. */
  refs: Record<string, string>;
  completed: string[];
  /** Where the tour was closed, to resume from the chapter list. */
  paused: { chapterId: string; stepIndex: number } | null;
  hubOpen: boolean;
  welcomeOpen: boolean;
  start: (chapterId: string, opts?: { continuous?: boolean; stepIndex?: number }) => void;
  goTo: (stepIndex: number) => void;
  /** Close and remember the step (Esc, "Exit"). */
  stop: () => void;
  /** Close with nothing to resume (the last chapter ended, or "Skip the tutorial"). */
  finish: () => void;
  complete: (chapterId: string) => void;
  setRef: (kind: string, id: string) => void;
  setHub: (open: boolean) => void;
  setWelcome: (open: boolean) => void;
  reset: () => void;
}

export const useTutorialStore = create<TutorialState>()(
  persist(
    (set) => ({
      chapterId: null,
      stepIndex: 0,
      continuous: false,
      refs: {},
      completed: [],
      paused: null,
      hubOpen: false,
      welcomeOpen: false,
      start: (chapterId, opts) =>
        set((s) => ({
          chapterId,
          stepIndex: opts?.stepIndex ?? 0,
          continuous: opts?.continuous ?? s.continuous,
          hubOpen: false,
          welcomeOpen: false,
          paused: null,
        })),
      goTo: (stepIndex) => set({ stepIndex }),
      stop: () =>
        set((s) => ({
          chapterId: null,
          stepIndex: 0,
          continuous: false,
          paused: s.chapterId ? { chapterId: s.chapterId, stepIndex: s.stepIndex } : s.paused,
        })),
      finish: () => set({ chapterId: null, stepIndex: 0, continuous: false, paused: null }),
      complete: (chapterId) =>
        set((s) => ({ completed: s.completed.includes(chapterId) ? s.completed : [...s.completed, chapterId] })),
      setRef: (kind, id) => set((s) => ({ refs: { ...s.refs, [kind]: id } })),
      setHub: (hubOpen) => set({ hubOpen }),
      setWelcome: (welcomeOpen) => set({ welcomeOpen }),
      reset: () => set({ chapterId: null, stepIndex: 0, continuous: false, refs: {}, completed: [], paused: null }),
    }),
    {
      name: "graphifai-tutorial",
      partialize: (s) => ({
        chapterId: s.chapterId,
        stepIndex: s.stepIndex,
        continuous: s.continuous,
        refs: s.refs,
        completed: s.completed,
        paused: s.paused,
      }),
    }
  )
);

/** Open the chapter list from anywhere (sidebar, command palette, settings, phone "More"). */
export function openTutorial() {
  useTutorialStore.getState().setHub(true);
}
