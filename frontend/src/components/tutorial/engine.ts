import type { RefKind, Step, Target, Until } from "./types";

/** The CSS selector for a step target: `tab:<value>` → that tab, a plain id → `[data-tour="id"]`. */
export function selectorFor(target: Target): string {
  if (target.startsWith("tab:")) return `[role="tab"][data-tab="${cssEscape(target.slice(4))}"]`;
  if (/^[\w-]+$/.test(target)) return `[data-tour="${target}"]`;
  return target;
}

function cssEscape(value: string) {
  return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(value) : value.replace(/"/g, '\\"');
}

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.01;
}

/** `:dataset`, `:model`… inside a target, replaced by the resolved ids (a row of one particular item). */
export function resolveTarget(target: Target | undefined, refs: Refs): Target | undefined {
  if (!target || !target.includes(":")) return target;
  return target.replace(/:(dataset|model|deployedModel|batch|competition)\b/g, (_, k: RefKind) => refs[k] ?? "__none__");
}

/** The first visible element for a target (the same id can sit in the sidebar and the phone sheet). */
export function findTarget(target: Target | undefined): HTMLElement | null {
  if (!target) return null;
  let nodes: NodeListOf<HTMLElement>;
  try {
    nodes = document.querySelectorAll<HTMLElement>(selectorFor(target));
  } catch {
    return null;
  }
  for (const el of Array.from(nodes)) if (visible(el)) return el;
  return null;
}

export type Refs = Partial<Record<RefKind, string | null>>;

/** "/studio/data/:dataset" → "/w/acme/studio/data/<id>"; null when an item it needs doesn't exist yet. */
export function resolveRoute(route: string, slug: string, refs: Refs): string | null {
  let missing = false;
  const path = route.replace(/:(\w+)/g, (_, kind: RefKind) => {
    const id = refs[kind];
    if (!id) missing = true;
    return id ?? "";
  });
  return missing ? null : `/w/${slug}${path}`;
}

/** Whether a pathname is the step's page (`*` matches anything, nothing included). */
export function onRoute(pathname: string, resolved: string): boolean {
  const clean = (p: string) => p.replace(/\/+$/, "") || "/";
  if (!resolved.includes("*")) return clean(pathname) === clean(resolved);
  const re = new RegExp("^" + clean(resolved).split("*").map(escapeRe).join("[^]*") + "$");
  return re.test(clean(pathname));
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Which kinds of item a step needs: the ones in its route plus `needs`. */
export function stepNeeds(step: Step): RefKind[] {
  const fromRoute = Array.from((step.route ?? "").matchAll(/:(\w+)/g), (m) => m[1] as RefKind);
  return Array.from(new Set([...(step.needs ?? []), ...fromRoute]));
}

/** Whether a "do" step's result is on screen. */
export function untilHolds(until: Until, ctx: { pathname: string; slug: string; refs: Refs }): boolean {
  if ("path" in until) {
    const resolved = resolveRoute(until.path, ctx.slug, ctx.refs);
    if (resolved === null || !onRoute(ctx.pathname, resolved)) return false;
    return !(until.except ?? []).some((e) => {
      const r = resolveRoute(e, ctx.slug, ctx.refs);
      return r !== null && onRoute(ctx.pathname, r);
    });
  }
  if ("selected" in until) {
    const el = findTarget(until.selected);
    return !!el && (el.getAttribute("aria-selected") === "true" || el.getAttribute("data-state") === "active");
  }
  if ("exists" in until) return !!findTarget(until.exists);
  if ("gone" in until) return !findTarget(until.gone);
  if ("value" in until) {
    const el = findTarget(until.value);
    const field =
      el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
        ? el
        : el?.querySelector<HTMLInputElement>("input,select,textarea") ?? null;
    const value = field ? String(field.value ?? "").trim() : "";
    return until.equals === undefined ? value.length > 0 : value === until.equals;
  }
  if ("ref" in until) return !!ctx.refs[until.ref];
  return false;
}

/** The text of a step with `**bold**` and `code` split out, for rendering. */
export function inlineParts(text: string): { kind: "text" | "bold" | "code"; text: string }[] {
  const parts: { kind: "text" | "bold" | "code"; text: string }[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) parts.push({ kind: "text", text: text.slice(last, m.index) });
    const token = m[0];
    parts.push(token.startsWith("**") ? { kind: "bold", text: token.slice(2, -2) } : { kind: "code", text: token.slice(1, -1) });
    last = m.index! + token.length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

export type Rect = { top: number; left: number; width: number; height: number };

/** Where the step card goes: beside the highlighted area on the side with the most room, kept on screen. */
export function placeCard(
  hole: Rect | null,
  card: { width: number; height: number },
  view: { width: number; height: number },
  prefer: Step["placement"] = "auto"
): { top: number; left: number } {
  const m = 14;
  if (!hole) return { top: Math.max(m, (view.height - card.height) / 2), left: Math.max(m, (view.width - card.width) / 2) };
  const room = {
    right: view.width - (hole.left + hole.width),
    left: hole.left,
    bottom: view.height - (hole.top + hole.height),
    top: hole.top,
  };
  const fits = {
    right: room.right >= card.width + 2 * m,
    left: room.left >= card.width + 2 * m,
    bottom: room.bottom >= card.height + 2 * m,
    top: room.top >= card.height + 2 * m,
  };
  type Side = keyof typeof room;
  const order: Side[] = ["right", "bottom", "left", "top"];
  let side: Side | null = prefer !== "auto" && prefer && fits[prefer] ? prefer : order.find((s) => fits[s]) ?? null;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  if (!side) {
    // No side has room (a big target): float over the corner with the most space.
    side = (Object.keys(room) as Side[]).sort((a, b) => room[b] - room[a])[0];
    const top = side === "top" ? m : side === "bottom" ? view.height - card.height - m : clamp(hole.top, m, view.height - card.height - m);
    const left = side === "left" ? m : side === "right" ? view.width - card.width - m : clamp(hole.left, m, view.width - card.width - m);
    return { top, left };
  }
  const cy = hole.top + hole.height / 2 - card.height / 2;
  const cx = hole.left + hole.width / 2 - card.width / 2;
  switch (side) {
    case "right":
      return { top: clamp(cy, m, view.height - card.height - m), left: hole.left + hole.width + m };
    case "left":
      return { top: clamp(cy, m, view.height - card.height - m), left: hole.left - card.width - m };
    case "bottom":
      return { top: hole.top + hole.height + m, left: clamp(cx, m, view.width - card.width - m) };
    case "top":
      return { top: hole.top - card.height - m, left: clamp(cx, m, view.width - card.width - m) };
  }
}
