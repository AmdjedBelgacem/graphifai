"""The competition deck: approach, validation, models, blend, score estimate and submission (PowerPoint).

Brand: Graphifai Blue (#0071E3) for data and emphasis, Ink (#1D1D1F) text, Paper (#F5F5F7) panels,
Inter type, the logo lockup on the title slide and the symbol in every footer
(brand/logo/GUIDELINES.md). Every number comes from the run's report; nothing is invented.
"""
from __future__ import annotations

import io
import re
import textwrap
from datetime import date
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from pptx import Presentation  # noqa: E402
from pptx.dml.color import RGBColor  # noqa: E402
from pptx.enum.shapes import MSO_SHAPE  # noqa: E402
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN  # noqa: E402
from pptx.util import Emu, Inches, Pt  # noqa: E402

ASSETS = Path(__file__).resolve().parent.parent / "assets" / "brand"
FONT = "Inter"
BLUE = RGBColor(0x00, 0x71, 0xE3)
INK = RGBColor(0x1D, 0x1D, 0x1F)
SECONDARY = RGBColor(0x6E, 0x6E, 0x73)
PAPER = RGBColor(0xF5, 0xF5, 0xF7)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
SUCCESS = RGBColor(0x1E, 0x7A, 0x35)
WARNING = RGBColor(0xC9, 0x34, 0x00)
DANGER = RGBColor(0xD7, 0x00, 0x15)
HEX = {"blue": "#0071E3", "blue_light": "#7FB8F1", "ink": "#1D1D1F", "secondary": "#6E6E73",
       "reference": "#8E8E93", "grid": "#E5E5EA"}
W, H = Inches(13.333), Inches(7.5)
MARGIN = Inches(0.7)


# ── Building blocks ─────────────────────────────────────────────────────


def _fmt(value, digits: int = 4) -> str:
    if value is None:
        return "—"
    if isinstance(value, float):
        return f"{value:.{digits}f}"
    return f"{value:,}" if isinstance(value, int) else str(value)


def _text(slide, text, x, y, w, h, *, size=16, bold=False, color=INK, align=PP_ALIGN.LEFT,
          anchor=MSO_ANCHOR.TOP, spacing=1.15):
    box = slide.shapes.add_textbox(x, y, w, h)
    frame = box.text_frame
    frame.word_wrap = True
    frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
    frame.vertical_anchor = anchor
    lines = text if isinstance(text, list) else [text]
    for i, line in enumerate(lines):
        p = frame.paragraphs[0] if i == 0 else frame.add_paragraph()
        p.alignment = align
        p.line_spacing = spacing
        run = p.add_run()
        run.text = str(line)
        run.font.name = FONT
        run.font.size = Pt(size)
        run.font.bold = bold
        run.font.color.rgb = color
        if i:
            p.space_before = Pt(size * 0.45)
    return box


def _panel(slide, x, y, w, h, fill=PAPER):
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, w, h)
    shape.adjustments[0] = 0.06
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill
    shape.line.fill.background()
    shape.shadow.inherit = False
    return shape


def _tile(slide, x, y, w, label, value, sub=None, *, color=INK, h=Inches(1.5)):
    _panel(slide, x, y, w, h)
    pad = Inches(0.25)
    _text(slide, label, x + pad, y + Inches(0.2), w - 2 * pad, Inches(0.3), size=13, color=SECONDARY)
    _text(slide, value, x + pad, y + Inches(0.5), w - 2 * pad, Inches(0.55), size=28, bold=True, color=color)
    if sub:
        _text(slide, sub, x + pad, y + Inches(1.05), w - 2 * pad, Inches(0.35), size=12, color=SECONDARY)


def _picture(slide, buf, x, y, w=None, h=None):
    if buf is not None:
        slide.shapes.add_picture(buf, x, y, width=w, height=h)


class Deck:
    def __init__(self, name: str):
        self.prs = Presentation()
        self.prs.slide_width, self.prs.slide_height = W, H
        self.name = name
        self.count = 0

    def slide(self, eyebrow: str | None = None, title: str | None = None):
        slide = self.prs.slides.add_slide(self.prs.slide_layouts[6])
        self.count += 1
        if title:
            if eyebrow:
                _text(slide, eyebrow, MARGIN, Inches(0.55), Inches(10), Inches(0.35), size=14, bold=True, color=BLUE)
            _text(slide, title, MARGIN, Inches(0.9), W - 2 * MARGIN, Inches(0.7), size=30, bold=True)
            symbol = ASSETS / "symbol.png"
            if symbol.exists():
                slide.shapes.add_picture(str(symbol), MARGIN, H - Inches(0.55), height=Inches(0.22))
            _text(slide, f"Graphifai · {self.name}", MARGIN + Inches(0.32), H - Inches(0.55), Inches(8),
                  Inches(0.25), size=10, color=SECONDARY, anchor=MSO_ANCHOR.MIDDLE)
            _text(slide, str(self.count), W - MARGIN - Inches(1), H - Inches(0.55), Inches(1), Inches(0.25),
                  size=10, color=SECONDARY, align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE)
        return slide

    def save(self) -> bytes:
        out = io.BytesIO()
        self.prs.save(out)
        return out.getvalue()


# ── Charts (one hue, a gray reference, labels on the marks) ─────────────


def _chart_font() -> str:
    from matplotlib import font_manager

    installed = {f.name for f in font_manager.fontManager.ttflist}
    return next((f for f in ("Inter", "Helvetica Neue", "Arial") if f in installed), "DejaVu Sans")


def _figure(width: float, height: float):
    plt.rcParams.update({"font.family": _chart_font(), "font.size": 11,
                         "axes.edgecolor": HEX["grid"], "axes.labelcolor": HEX["secondary"],
                         "xtick.color": HEX["secondary"], "ytick.color": HEX["ink"]})
    fig, ax = plt.subplots(figsize=(width, height), dpi=200)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    ax.grid(axis="x", color=HEX["grid"], linewidth=0.8)
    ax.set_axisbelow(True)
    return fig, ax


def _png(fig) -> io.BytesIO:
    buf = io.BytesIO()
    fig.tight_layout()
    fig.savefig(buf, format="png", transparent=True)
    plt.close(fig)
    buf.seek(0)
    return buf


def _bars(labels, values, *, errors=None, highlight=None, reference=None, reference_label=None,
          xlabel="", width=7.2, digits=4, percent=False):
    rows = [(l, v, e) for l, v, e in zip(labels, values, errors or [None] * len(values)) if v is not None]
    if not rows:
        return None
    rows = rows[::-1]
    fig, ax = _figure(width, max(1.5, 0.48 * len(rows) + 0.9))
    ys = range(len(rows))
    colors = [HEX["blue"] if (highlight is None or l in highlight) else HEX["blue_light"] for l, _, _ in rows]
    ax.barh(list(ys), [v for _, v, _ in rows], height=0.56, color=colors,
            xerr=[e or 0 for _, _, e in rows] if errors else None, error_kw={"ecolor": HEX["ink"], "lw": 1, "capsize": 3})
    ax.set_yticks(list(ys), [textwrap.shorten(str(l), 34) for l, _, _ in rows])
    lo = min(min(v for _, v, _ in rows), reference if reference is not None else 0, 0)
    hi = max(max(v for _, v, _ in rows), reference if reference is not None else 0)
    span = (hi - lo) or 1
    for y, (_, v, e) in zip(ys, rows):
        ax.text(v + (e or 0) + span * 0.015, y, f"{v:.0%}" if percent else f"{v:.{digits}f}", va="center",
                fontsize=10, color=HEX["ink"])
    if reference is not None:
        ax.axvline(reference, color=HEX["reference"], linestyle="--", linewidth=1.2)
        if reference_label:
            ax.text(reference, len(rows) - 0.4, f" {reference_label}", color=HEX["secondary"], fontsize=9, va="bottom")
    ax.set_xlim(lo - span * 0.02, hi + span * 0.22)
    ax.set_xlabel(xlabel)
    return _png(fig)


def _fold_dots(scores, mean, *, label: str, width=6.2):
    if not scores:
        return None
    fig, ax = _figure(width, 2.6)
    ax.grid(axis="x", visible=False)
    ax.grid(axis="y", color=HEX["grid"], linewidth=0.8)
    xs = list(range(1, len(scores) + 1))
    ax.scatter(xs, scores, s=70, color=HEX["blue"], zorder=3, edgecolors="white", linewidths=1.5)
    ax.axhline(mean, color=HEX["ink"], linewidth=1.2)
    ax.text(len(scores) + 0.35, mean, f"mean {mean:.4f}", va="center", fontsize=10, color=HEX["ink"])
    ax.set_xticks(xs, [f"Fold {i}" for i in xs])
    ax.set_xlim(0.5, len(scores) + 1.6)
    ax.set_ylabel(label)
    return _png(fig)


# ── The deck ────────────────────────────────────────────────────────────


def _short_metric(label: str) -> str:
    """"Area under the ROC curve (AUC)" -> "AUC"; a parenthetical with spaces is not a short name."""
    m = re.search(r"\(([^)\s]+)\)\s*$", label)
    return m.group(1) if m else label


def build_competition_deck(name: str, brief: str, report: dict) -> bytes:
    spec = report.get("spec") or {}
    metric = report.get("metric") or {}
    estimate = report.get("estimate") or {}
    baseline = estimate.get("baseline") or {}
    validation = report.get("validation") or {}
    adversarial = report.get("adversarial")
    blend = report.get("blend") or {}
    submission = report.get("submission") or {}
    data = report.get("data") or {}
    columns = report.get("columns") or {}
    candidates = [c for c in report.get("candidates") or [] if c.get("score") is not None]
    direction = "higher is better" if metric.get("higher_is_better") else "lower is better"
    deck = Deck(name)

    # 1. Title
    s = deck.slide()
    _panel(s, 0, 0, W, H, fill=PAPER).adjustments[0] = 0
    lockup = ASSETS / "lockup.png"
    if lockup.exists():
        s.shapes.add_picture(str(lockup), MARGIN, Inches(0.7), height=Inches(0.42))
    _text(s, "Competition mode", MARGIN, Inches(2.35), Inches(10), Inches(0.4), size=18, bold=True, color=BLUE)
    _text(s, name, MARGIN, Inches(2.8), Inches(11.5), Inches(1.6), size=44, bold=True)
    sub = f"Predicting {spec.get('target')} · scored by {metric.get('label')} ({direction})"
    _text(s, sub, MARGIN, Inches(4.5), Inches(11.5), Inches(0.5), size=18, color=SECONDARY)
    _text(s, date.today().strftime("%B %Y").replace(" 0", " "), MARGIN, H - Inches(1.1), Inches(6), Inches(0.4),
          size=14, color=SECONDARY)

    # 2. The task
    s = deck.slide("The brief", "What the competition asks for")
    output_text = {"value": "a number per row", "label": "one class per row",
                   "probability": f"the probability of {spec.get('positive_class')}",
                   "probabilities": "one probability per class", "ranked": f"the top {spec.get('k')} classes, ranked"}
    rows = [("Predict", f"{spec.get('target')} ({spec.get('task')})"),
            ("Scored by", f"{metric.get('label')}, {direction}"),
            ("Submission", f"{output_text.get(spec.get('output'), spec.get('output'))}, columns "
                           f"{', '.join(map(str, submission.get('columns') or []))}"),
            ("Row id", str(spec.get("id_column"))),
            ("Files", f"{_fmt(data.get('train_rows'))} training rows, {_fmt(data.get('test_rows'))} test rows")]
    y = Inches(1.9)
    for label, value in rows:
        _text(s, label, MARGIN, y, Inches(2.2), Inches(0.4), size=15, color=SECONDARY)
        _text(s, value, MARGIN + Inches(2.3), y, Inches(5.2), Inches(0.6), size=15)
        y += Inches(0.72)
    _panel(s, Inches(8.3), Inches(1.9), Inches(4.33), Inches(4.6))
    excerpt = spec.get("summary") or " ".join((brief or "No brief text was given.").split())
    _text(s, "From the brief", Inches(8.55), Inches(2.1), Inches(3.9), Inches(0.3), size=13, bold=True, color=BLUE)
    _text(s, textwrap.shorten(excerpt, 520, placeholder=" …"), Inches(8.55), Inches(2.5), Inches(3.85),
          Inches(3.8), size=13, color=INK, spacing=1.25)

    # 3. Result at a glance
    s = deck.slide("Result", "The estimate, before the leaderboard")
    spread = estimate.get("std")
    checks = submission.get("checks") or []
    passed = sum(1 for c in checks if c.get("ok"))
    tile_w = Inches(2.85)
    gap = Inches(0.2)
    _tile(s, MARGIN, Inches(1.9), tile_w, f"Cross-validated {_short_metric(metric.get('label') or metric.get('key') or '')}", _fmt(estimate.get("mean")),
          f"± {_fmt(spread)} across folds" if spread is not None else None, color=BLUE)
    _tile(s, MARGIN + (tile_w + gap), Inches(1.9), tile_w, "No-skill baseline", _fmt(baseline.get("mean")),
          baseline.get("description"))
    best = blend.get("best_single") or {}
    best_label = next((c.get("label") for c in candidates if c.get("name") == best.get("name")), best.get("name"))
    _tile(s, MARGIN + 2 * (tile_w + gap), Inches(1.9), tile_w, "Best single model", _fmt(best.get("mean", best.get("score"))),
          textwrap.shorten(str(best_label or ""), 34))
    _tile(s, MARGIN + 3 * (tile_w + gap), Inches(1.9), tile_w, "Submission checks", f"{passed} of {len(checks)}",
          "ready to upload" if submission.get("valid") else "needs attention",
          color=SUCCESS if submission.get("valid") else DANGER)
    _text(s, estimate.get("note") or "", MARGIN, Inches(3.75), Inches(11.8), Inches(1.0), size=15, color=SECONDARY,
          spacing=1.3)
    points = [f"Validation: {validation.get('reason', '')}"]
    if adversarial:
        points.append(f"Train vs test: {adversarial.get('detail')} (AUC {adversarial.get('auc'):.2f})")
    points.append(f"Blend of {len(blend.get('weights') or [])} model(s), chosen by ensemble selection on "
                  "out-of-fold predictions.")
    _text(s, [f"• {p}" for p in points], MARGIN, Inches(4.8), Inches(11.8), Inches(1.9), size=15, spacing=1.25)

    # 4. Data
    s = deck.slide("Data", "Rows and columns")
    used, dropped = columns.get("used") or [], columns.get("dropped") or {}
    _tile(s, MARGIN, Inches(1.9), Inches(2.6), "Training rows", _fmt(data.get("train_rows")),
          f"{_fmt(data.get('dropped_rows'))} without a target left out" if data.get("dropped_rows") else None)
    _tile(s, MARGIN, Inches(3.6), Inches(2.6), "Test rows", _fmt(data.get("test_rows")))
    _tile(s, MARGIN, Inches(5.3), Inches(2.6), "Columns used", _fmt(len(used)), f"{len(dropped)} left out",
          h=Inches(1.4))
    left = MARGIN + Inches(2.9)
    roles = columns.get("roles") or {}
    role_names = {"numeric": "Numbers", "categorical": "Categories", "high_cardinality": "Many-valued categories",
                  "dates": "Dates", "text": "Free text", "images": "Images"}
    lines = [f"{role_names[r]}: {', '.join(map(str, cols[:8]))}{' …' if len(cols) > 8 else ''}"
             for r, cols in roles.items() if cols]
    if dropped:
        lines.append("Left out: " + ", ".join(f"{c} ({r})" for c, r in list(dropped.items())[:8])
                     + (" …" if len(dropped) > 8 else ""))
    counts = data.get("class_counts")
    _text(s, lines, left, Inches(1.9), Inches(4.6) if counts else Inches(9), Inches(4.8), size=14, spacing=1.25)
    if counts:
        total = sum(counts.values()) or 1
        top = sorted(counts.items(), key=lambda kv: -kv[1])[:10]
        _picture(s, _bars([k for k, _ in top], [v / total for _, v in top], xlabel="Share of training rows",
                          width=4.6, percent=True), Inches(8.0), Inches(1.8), w=Inches(4.6))

    # 5. Validation
    s = deck.slide("Validation", "Folds that look like the test")
    _text(s, validation.get("reason") or "", MARGIN, Inches(1.9), Inches(5.4), Inches(1.6), size=16, spacing=1.3)
    _text(s, f"{validation.get('folds')} folds; every model is scored on the same ones with the competition's metric.",
          MARGIN, Inches(3.4), Inches(5.4), Inches(0.8), size=14, color=SECONDARY)
    if adversarial:
        color = SUCCESS if adversarial["auc"] < 0.6 else WARNING if adversarial["auc"] < 0.9 else DANGER
        _tile(s, MARGIN, Inches(4.3), Inches(5.4), "Can a model tell training from test rows? (AUC)",
              f"{adversarial['auc']:.2f} · {adversarial['verdict']}", None, color=color, h=Inches(1.25))
        _text(s, adversarial.get("detail") or "", MARGIN, Inches(5.7), Inches(5.4), Inches(1.0), size=13,
              color=SECONDARY)
        feats = adversarial.get("top_features") or []
        _text(s, "What sets the test rows apart", Inches(6.9), Inches(1.9), Inches(5.6), Inches(0.35), size=14,
              bold=True)
        _picture(s, _bars([f["feature"] for f in feats], [f["share"] for f in feats], percent=True,
                          xlabel="Share of the train-vs-test model's splits", width=5.6),
                 Inches(6.9), Inches(2.35), w=Inches(5.6))

    # 6. Models compared
    s = deck.slide("Search", "Every model on the same folds")
    names = [c["label"] for c in candidates]
    blend_members = {w["name"] for w in blend.get("weights") or []}
    highlight = {c["label"] for c in candidates if c["name"] in blend_members}
    _picture(s, _bars(names, [c.get("mean", c["score"]) for c in candidates], errors=[c.get("std") for c in candidates],
                      highlight=highlight, reference=baseline.get("mean"), reference_label="no-skill baseline",
                      xlabel=f"Cross-validated {metric.get('label')} ({direction})", width=8.2),
             MARGIN, Inches(1.8), w=Inches(8.2))
    tuned = [c for c in report.get("candidates") or [] if c.get("tuned")]
    notes = ["Dark bars are in the blend; whiskers are the spread across folds."]
    for c in tuned:
        t = c["tuned"]
        notes.append(f"{c['label']}: {t.get('trials')} tuning tries"
                     + (" improved it." if t.get("improved") else ", none beat the defaults."))
    skipped = [c for c in report.get("candidates") or [] if c.get("skipped") or c.get("error")]
    for c in skipped:
        notes.append(f"{c['name']}: {'skipped (' + c['skipped'] + ')' if c.get('skipped') else 'failed'}")
    _text(s, notes, Inches(9.2), Inches(1.9), Inches(3.4), Inches(4.8), size=13, color=SECONDARY, spacing=1.3)

    # 7. Blend
    s = deck.slide("Blend", "Combining the best models")
    weights = blend.get("weights") or []
    _picture(s, _bars([w["label"] for w in weights], [w["weight"] for w in weights], percent=True,
                      xlabel="Weight in the blend", width=6.4), MARGIN, Inches(1.8), w=Inches(6.4))
    post = blend.get("post_process")
    lines = [f"Blend: {_fmt(estimate.get('score'))} vs best single model {_fmt(best.get('score'))} "
             f"({metric.get('key')}, out-of-fold)."]
    if post and post.get("kind") == "threshold":
        lines.append(f"Yes/no cut-off moved from 0.50 to {post['value']:.2f} on out-of-fold rows "
                     f"({_fmt(post.get('oof_before'))} → {_fmt(post.get('oof_after'))}).")
    elif post and post.get("kind") == "cutpoints":
        lines.append("Ratings are cut from the expected class at tuned cut-points "
                     f"({', '.join(f'{c:.2f}' for c in post['values'])}): "
                     f"{_fmt(post.get('oof_before'))} → {_fmt(post.get('oof_after'))}.")
    if blend.get("log_target"):
        lines.append("Models learn log(1 + target), the scale RMSLE measures, and predictions are never negative.")
    if blend.get("balanced_classes"):
        lines.append("Classes are weighted equally during training, as the metric does.")
    lines.append("Every model in the blend is refit on all training rows before predicting the test file.")
    _text(s, lines, Inches(7.6), Inches(1.9), Inches(5.0), Inches(4.8), size=15, spacing=1.3)

    # 8. Score estimate
    s = deck.slide("Estimate", "How sure the score is")
    _picture(s, _fold_dots(estimate.get("fold_scores") or [], estimate.get("mean") or 0,
                           label=str(metric.get("key"))), MARGIN, Inches(1.8), w=Inches(7.2))
    _tile(s, Inches(8.3), Inches(1.9), Inches(4.3), "Likely range (mean ± one fold spread)",
          f"{_fmt(estimate.get('low'))} – {_fmt(estimate.get('high'))}" if spread is not None else _fmt(estimate.get("mean")),
          color=BLUE)
    _text(s, estimate.get("note") or "", Inches(8.3), Inches(3.65), Inches(4.3), Inches(2.8), size=14,
          color=SECONDARY, spacing=1.3)

    # 9. Submission
    s = deck.slide("Submission", "submission.csv, checked like Kaggle checks it")
    y = Inches(1.9)
    for c in checks[:10]:
        _text(s, "✓" if c.get("ok") else "✕", MARGIN, y, Inches(0.3), Inches(0.35), size=15, bold=True,
              color=SUCCESS if c.get("ok") else DANGER)
        _text(s, f"{c.get('check')}: {c.get('detail')}", MARGIN + Inches(0.35), y, Inches(5.4), Inches(0.4), size=13)
        y += Inches(0.44)
    preview = submission.get("preview") or []
    cols = (submission.get("columns") or [])[:5]
    if preview and cols:
        n_rows = min(len(preview), 8)
        table = s.shapes.add_table(n_rows + 1, len(cols), Inches(6.8), Inches(1.9), Inches(5.8),
                                   Inches(0.36) * (n_rows + 1)).table
        for j, col in enumerate(cols):
            _cell(table.cell(0, j), str(col), bold=True, fill=PAPER)
            for i in range(n_rows):
                value = preview[i].get(col)
                _cell(table.cell(i + 1, j), _fmt(value, 4) if isinstance(value, float) else str(value), fill=WHITE)

    # 10. Reproduce and next steps
    s = deck.slide("Next", "Reproduce it, then push further")
    _text(s, ["• The notebook repeats the run with the same folds, models, weights and cut-offs, prints its "
              "cross-validated score next to the platform's and writes submission.csv.",
              "• Upload submission.csv on the competition's Submit page; the public leaderboard scores part of "
              "the test rows, so expect it to move a little from the estimate.",
              "• To go further: a longer search budget, features that encode domain knowledge, and checking the "
              "columns that set the test rows apart."],
          MARGIN, Inches(1.9), Inches(11.8), Inches(3), size=16, spacing=1.35)
    _panel(s, MARGIN, Inches(4.9), Inches(11.9), Inches(1.6))
    _text(s, "Limits", MARGIN + Inches(0.3), Inches(5.1), Inches(4), Inches(0.35), size=14, bold=True, color=BLUE)
    _text(s, "Tabular data with one target. Images and text use compact built-in features; several linked tables, "
             "files larger than memory and multi-target tasks are not covered by competition mode.",
          MARGIN + Inches(0.3), Inches(5.5), Inches(11.3), Inches(0.9), size=13, color=SECONDARY, spacing=1.3)
    return deck.save()


def _cell(cell, text, *, bold=False, fill=WHITE):
    cell.fill.solid()
    cell.fill.fore_color.rgb = fill
    cell.margin_left = cell.margin_right = Emu(60000)
    frame = cell.text_frame
    frame.paragraphs[0].text = ""
    run = frame.paragraphs[0].add_run()
    run.text = textwrap.shorten(text, 28, placeholder="…")
    run.font.name = FONT
    run.font.size = Pt(11)
    run.font.bold = bold
    run.font.color.rgb = INK
