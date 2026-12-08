import type { LucideIcon } from "lucide-react";

/** Something a step points at: a `data-tour="…"` id, `tab:<value>` (a TabsTrigger), or a CSS selector. */
export type Target = string;

/** Items a chapter works on. Resolved per workspace: the tutorial's own sample first, else the newest usable one. */
export type RefKind = "dataset" | "model" | "deployedModel" | "batch" | "competition";

/** When a "do" step is done: the page shows what the click did, never just "a click happened". */
export type Until =
  // The URL (inside /w/:slug) matches; `:dataset`, `:model`… are the resolved items, `*` anything (including
  // "new" or "train": list those in `except`, e.g. { path: "/studio/models/*", except: ["/studio/models/train"] }).
  | { path: string; except?: string[] }
  | { selected: Target } // a tab became the active one
  | { exists: Target } // something appeared (a dialog, a result)
  | { gone: Target } // something went away (a dialog closed)
  | { value: Target; equals?: string } // a field has a value (any value when `equals` is left out)
  | { ref: RefKind }; // an item of this kind now exists (e.g. a model trained during the tour)

export interface Step {
  id: string;
  title: string;
  /** Paragraphs. `**bold**` and `code` are rendered. */
  body: string[];
  /** A short list under the text (what each option means, what to look for). */
  bullets?: string[];
  /** A tip in a softer box: shortcuts, gotchas, what experts do. */
  tip?: string;
  /** The page this step happens on, inside /w/:slug (e.g. "/studio/data/:dataset"). Opened automatically. */
  route?: string;
  target?: Target;
  /**
   * "read": Next button. "do": the person does it (click, type, choose) and the step moves on by itself once
   * `until` holds; "Skip this step" is always there. Without `until`, a click on the target is enough.
   */
  mode?: "read" | "do";
  until?: Until;
  /**
   * Explain-only, said out loud: the target is shown but can't be clicked during the tour (delete, deploy, invite,
   * submit…). Every "read" step's highlight is inert anyway; only "do" steps let clicks through.
   */
  blocked?: boolean;
  /** Said instead of pointing when the target isn't on screen (no permission, empty list, narrow window). */
  missing?: string;
  /**
   * Only about something some pages have (regression charts on a classifier's page, a tuned model's search…):
   * when its target isn't on the page the step passes by itself, in the direction the person was going, instead
   * of showing `missing`.
   */
  optional?: boolean;
  /** Items this step's route needs. When there is none yet the step says how to get one. */
  needs?: RefKind[];
  /** The permission the target needs (hidden for roles without it). */
  permission?: string;
  /** Before showing: open the inspector slide-over (narrow windows) or close it. */
  prepare?: "open-inspector" | "close-inspector";
  /** Before showing: make this tab the active one (a reading step about a tab's content). */
  selectTab?: string;
  /**
   * The tutorial's sample files: "churn" / "competition" are added to the workspace (a real upload + analysis);
   * "newRows" is a CSV of 300 new subscribers downloaded to the computer (the batch page takes files from disk).
   */
  offerSample?: "churn" | "newRows" | "competition";
  /** A button that types this text into the step's target field for the person (e.g. the sample brief). */
  fill?: { label: string; text: string };
  placement?: "auto" | "right" | "left" | "top" | "bottom";
}

export interface Chapter {
  id: string;
  title: string;
  summary: string;
  icon: LucideIcon;
  /** Minutes, roughly. */
  minutes: number;
  steps: Step[];
}
