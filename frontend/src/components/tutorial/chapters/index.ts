import type { Chapter } from "../types";
import { data, overview, workbench } from "./basics";
import { deploy, model } from "./models";
import { compare, predictions, statistics } from "./predict";
import { train } from "./train";
import { competitions, settings, team } from "./workspace";

/** The tutorial, in the order "Take the whole tour" plays it. Ids `train`, `deploy`, `predictions`,
 * `competitions` are linked from steps that need a model, a deployed model, a batch or a competition. */
export const CHAPTERS: Chapter[] = [
  workbench,
  overview,
  data,
  train,
  model,
  deploy,
  predictions,
  compare,
  statistics,
  competitions,
  team,
  settings,
];
