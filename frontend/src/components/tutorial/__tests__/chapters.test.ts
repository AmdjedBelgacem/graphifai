/**
 * The tutorial's chapters against the source: every place a step points at must exist, every page it opens
 * must be a real route, and no step may let a click through to something that deletes, deploys, sends or submits.
 * A renamed `data-tour` id breaks a step silently in the browser; here it breaks the build.
 */
import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { CHAPTERS } from "../chapters";
import { NEED_CHAPTER } from "../TourRunner";
import { selectorFor } from "../engine";
import type { Step } from "../types";

const SRC = path.resolve(__dirname, "../../..");
const WORKSPACE_APP = path.join(SRC, "app/(dashboard)/w/[workspaceSlug]");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" || e.name === "node_modules" ? [] : sourceFiles(p);
    return /\.(tsx?|jsx?)$/.test(e.name) ? [p] : [];
  });
}

const sources = sourceFiles(SRC)
  .filter((f) => !f.includes(`${path.sep}tutorial${path.sep}`))
  .map((f) => fs.readFileSync(f, "utf8"));
const all = sources.join("\n");

/** Every data-tour id written in the app: literals, `tour` props, defaults and template patterns. */
const literalIds = new Set<string>();
const patternIds: RegExp[] = [];
for (const m of all.matchAll(/\b(?:data-tour|tour)\s*=\s*"([\w-]+)"/g)) literalIds.add(m[1]);
for (const m of all.matchAll(/\btour\s*\?\?\s*"([\w-]+)"/g)) literalIds.add(m[1]);
for (const m of all.matchAll(/\b(?:data-tour|tour)\s*=\s*\{\s*`([^`]+)`\s*\}/g)) {
  const re = m[1].split(/\$\{[^}]+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\w-]+");
  patternIds.push(new RegExp(`^${re}$`));
}
// `tour={cond ? "a" : "b"}` and similar: any quoted id inside a tour={…} expression.
for (const m of all.matchAll(/\b(?:data-tour|tour)\s*=\s*\{([^}]*)\}/g)) {
  for (const q of m[1].matchAll(/"([\w-]+)"/g)) literalIds.add(q[1]);
}
const hasId = (id: string) => literalIds.has(id) || patternIds.some((re) => re.test(id));
const hasTab = (value: string) =>
  new RegExp(`TabsTrigger[^>]*value=(?:"${value}"|\\{"${value}"\\})`).test(all) ||
  new RegExp(`value:\\s*"${value}"`).test(all);

/** The ids inside a target: `tab:x`, a plain id, or `[data-tour="x"]` parts of a selector. */
function idsIn(target: string): { tabs: string[]; ids: string[] } {
  if (target.startsWith("tab:")) return { tabs: [target.slice(4)], ids: [] };
  if (/^[\w-]+$/.test(target)) return { tabs: [], ids: [target] };
  return { tabs: [], ids: Array.from(target.matchAll(/data-tour="([\w-]+)"/g), (m) => m[1]) };
}

function targetsOf(step: Step): string[] {
  const out = [step.target];
  const u = step.until as Record<string, unknown> | undefined;
  for (const key of ["selected", "exists", "gone", "value"]) if (typeof u?.[key] === "string") out.push(u[key] as string);
  return out.filter((t): t is string => !!t);
}

/** Whether "/studio/models/:model/whatif" is a page under app/(dashboard)/w/[workspaceSlug]. */
function routeExists(route: string): boolean {
  let dir = WORKSPACE_APP;
  const wild = route.includes("*");
  for (const seg of route.replace(/\*.*$/, "").split("/").filter(Boolean)) {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
    const next = seg.startsWith(":")
      ? entries.find((e) => /^\[[^.\]]+\]$/.test(e.name))
      : entries.find((e) => e.name === seg) ?? entries.find((e) => /^\[[^.\]]+\]$/.test(e.name));
    if (!next) return false;
    dir = path.join(dir, next.name);
  }
  return wild || fs.existsSync(path.join(dir, "page.tsx"));
}

/** Controls that delete, deploy, send, submit or sign out: a step may show them, never let a click through. */
const DANGEROUS = /(^|-)(delete|deploy|undeploy|rollback|revoke|remove|disconnect|logout|archive|submit|send|resend|invite-send|danger)(-|$)/;
/** Ids that match the pattern but only create something of the person's own, which the tour is allowed to do. */
const SAFE = new Set(["upload-submit", "train-submit", "batch-submit", "competition-submit", "stat-submit"]);

describe("tutorial chapters", () => {
  it("has unique chapter ids and unique step ids per chapter", () => {
    const ids = CHAPTERS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CHAPTERS) {
      const steps = c.steps.map((s) => s.id);
      expect(new Set(steps).size, `duplicate step id in ${c.id}`).toBe(steps.length);
      expect(c.steps.length, `${c.id} has no steps`).toBeGreaterThan(0);
    }
  });

  it("points every 'needs' at a chapter that exists", () => {
    for (const id of Object.values(NEED_CHAPTER)) expect(CHAPTERS.map((c) => c.id)).toContain(id);
  });

  it.each(CHAPTERS.flatMap((c) => c.steps.map((s) => [`${c.id}:${s.id}`, s] as const)))("%s: targets exist", (_, step) => {
    for (const t of targetsOf(step)) {
      expect(() => selectorFor(t)).not.toThrow();
      const { tabs, ids } = idsIn(t);
      for (const tab of tabs) expect(hasTab(tab), `no tab with value "${tab}"`).toBe(true);
      for (const id of ids) expect(hasId(id), `no data-tour="${id}" in src`).toBe(true);
    }
  });

  it.each(CHAPTERS.flatMap((c) => c.steps.map((s) => [`${c.id}:${s.id}`, s] as const)))("%s: well formed", (_, step) => {
    expect(step.title.trim()).not.toBe("");
    expect(step.body.length).toBeGreaterThan(0);
    if (step.route) expect(routeExists(step.route), `no page for ${step.route}`).toBe(true);
    const u = step.until as { path?: string } | undefined;
    if (u?.path) expect(routeExists(u.path), `no page for ${u.path}`).toBe(true);
    if (step.mode === "do") expect(step.target || step.until, "a 'do' step needs a target or an until").toBeTruthy();
    if (step.selectTab) expect(hasTab(step.selectTab), `no tab "${step.selectTab}"`).toBe(true);
    // Nothing irreversible goes through during the tour.
    for (const t of targetsOf(step)) {
      for (const id of idsIn(t).ids) {
        if (step.mode === "do" && !step.blocked && DANGEROUS.test(id) && !SAFE.has(id)) {
          throw new Error(`${id}: a "do" step can't click a control that deletes, deploys, sends or submits`);
        }
      }
    }
  });
});
