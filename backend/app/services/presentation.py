"""Presentation generation service — builds 12-slide analysis PPTX with charts."""

from __future__ import annotations

import io
import logging
import textwrap
from datetime import datetime
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import numpy as np
import pandas as pd
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.util import Inches, Pt, Emu

log = logging.getLogger(__name__)

# ── Theme colors (brand: brand/logo/GUIDELINES.md) ─────────────────────
C_DARK    = RGBColor(0x1D, 0x1D, 0x1F)   # Ink
C_MED     = RGBColor(0x00, 0x71, 0xE3)   # Graphifai Blue
C_LIGHT   = RGBColor(0x7F, 0xB8, 0xF1)   # Blue, light step
C_ACCENT  = RGBColor(0x1E, 0x7A, 0x35)   # Success
C_WARN    = RGBColor(0xD7, 0x00, 0x15)   # Destructive
C_GOLD    = RGBColor(0xC9, 0x34, 0x00)   # Warning
C_GRAY    = RGBColor(0x6E, 0x6E, 0x73)   # Secondary label
C_DARK_GRAY = RGBColor(0x6E, 0x6E, 0x73)
C_BLACK   = RGBColor(0x1D, 0x1D, 0x1F)   # Ink
C_WHITE   = RGBColor(0xFF, 0xFF, 0xFF)
C_LIGHT_BG = RGBColor(0xF5, 0xF5, 0xF7)  # Paper
C_CARD_BG = RGBColor(0xF5, 0xF5, 0xF7)   # Paper panels
C_SUBTLE  = RGBColor(0xE5, 0xE5, 0xEA)   # Hairline

MPL_COLORS = ["#0071E3", "#7FB8F1", "#1D1D1F", "#1E7A35", "#C93400",
              "#D70015", "#6E6E73", "#004C99", "#5AC8FA", "#8E8E93"]
MPL_CMAP = "Blues"

SLIDE_W = Inches(13.333)
SLIDE_H = Inches(7.5)
TOTAL_SLIDES = 12

# ── Helpers ───────────────────────────────────────────────────────────


def _add_slide_number(slide, num: int):
    """Add subtle slide number footer."""
    txBox = slide.shapes.add_textbox(Inches(12.2), Inches(7.1), Inches(0.8), Inches(0.3))
    tf = txBox.text_frame
    p = tf.paragraphs[0]
    p.text = f"{num}"
    p.font.size = Pt(9)
    p.font.color.rgb = C_GRAY
    p.alignment = PP_ALIGN.RIGHT


def _add_accent_line(slide, top: float = 0.9):
    """Thin accent line below title bar."""
    line = slide.shapes.add_shape(
        1, Inches(0), Inches(top), SLIDE_W, Inches(0.03),
    )
    line.fill.solid()
    line.fill.fore_color.rgb = C_LIGHT
    line.line.fill.background()


def _add_title_bar(slide, text: str):
    """Dark header bar at top of every content slide."""
    shape = slide.shapes.add_shape(
        1, Inches(0), Inches(0), SLIDE_W, Inches(0.9),
    )
    shape.fill.solid()
    shape.fill.fore_color.rgb = C_DARK
    shape.line.fill.background()
    tf = shape.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = text
    p.font.size = Pt(22)
    p.font.bold = True
    p.font.color.rgb = C_WHITE
    p.alignment = PP_ALIGN.LEFT
    tf.margin_left = Inches(0.6)
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    _add_accent_line(slide)


def _add_subtitle(slide, text: str, top: float = 1.05):
    txBox = slide.shapes.add_textbox(Inches(0.6), Inches(top), Inches(12), Inches(0.35))
    tf = txBox.text_frame
    p = tf.paragraphs[0]
    p.text = text
    p.font.size = Pt(11)
    p.font.color.rgb = C_DARK_GRAY


def _add_text(slide, text: str, left, top, width, height, size=11, bold=False,
              color=C_BLACK, align=PP_ALIGN.LEFT):
    txBox = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
    tf = txBox.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = text
    p.font.size = Pt(size)
    p.font.bold = bold
    p.font.color.rgb = color
    p.alignment = align
    return tf


def _add_card(slide, left, top, width, height, fill_color=C_CARD_BG):
    """Add a rounded-corner card background."""
    shape = slide.shapes.add_shape(
        1, Inches(left), Inches(top), Inches(width), Inches(height),
    )
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill_color
    shape.line.color.rgb = C_SUBTLE
    shape.line.width = Pt(0.5)
    return shape


def _add_stat_card(slide, left, top, label: str, value: str, color=C_DARK):
    """Add a stat card with label and large value."""
    _add_card(slide, left, top, 2.8, 1.4)
    _add_text(slide, label, left + 0.2, top + 0.15, 2.4, 0.3, size=10, color=C_DARK_GRAY)
    _add_text(slide, value, left + 0.2, top + 0.5, 2.4, 0.6, size=22, bold=True, color=color)


def _add_table(slide, headers: list[str], rows: list[list[str]],
               left, top, width, row_h=0.35, font_size=10, header_color=C_DARK):
    n_rows = len(rows) + 1
    n_cols = len(headers)
    tbl_shape = slide.shapes.add_table(n_rows, n_cols, Inches(left), Inches(top),
                                        Inches(width), Inches(row_h * n_rows))
    tbl = tbl_shape.table

    for i, h in enumerate(headers):
        cell = tbl.cell(0, i)
        cell.text = h
        for p in cell.text_frame.paragraphs:
            p.font.size = Pt(font_size)
            p.font.bold = True
            p.font.color.rgb = C_WHITE
            p.alignment = PP_ALIGN.CENTER
        cell.fill.solid()
        cell.fill.fore_color.rgb = header_color

    for r_idx, row in enumerate(rows, 1):
        for c_idx, val in enumerate(row):
            cell = tbl.cell(r_idx, c_idx)
            cell.text = str(val)
            for p in cell.text_frame.paragraphs:
                p.font.size = Pt(font_size)
                p.font.color.rgb = C_BLACK
                p.alignment = PP_ALIGN.CENTER if c_idx > 0 else PP_ALIGN.LEFT
            if r_idx % 2 == 0:
                cell.fill.solid()
                cell.fill.fore_color.rgb = C_LIGHT_BG

    return tbl_shape


def _fig_to_bytes(fig) -> io.BytesIO:
    buf = io.BytesIO()
    try:
        fig.savefig(buf, format="png", dpi=150, bbox_inches="tight",
                    facecolor="white", edgecolor="none")
    except ValueError as e:
        if "too large" in str(e):
            log.warning("Chart image too large, rendering placeholder: %s", e)
            plt.close(fig)
            fig_new = plt.figure(figsize=(8, 4))
            fig_new.patch.set_facecolor("white")
            fig_new.text(0.5, 0.5, "Chart unavailable — data too large to render",
                        ha="center", va="center", fontsize=13, color="#5D6D7E",
                        style="italic")
            fig_new.savefig(buf, format="png", dpi=150, bbox_inches="tight",
                           facecolor="white", edgecolor="none")
            plt.close(fig_new)
            buf.seek(0)
            return buf
        raise
    plt.close(fig)
    buf.seek(0)
    return buf


def _safe_num(val):
    """Convert to float if numeric, else None."""
    if val is None:
        return None
    try:
        f = float(val)
        if np.isnan(f) or np.isinf(f):
            return None
        return f
    except (TypeError, ValueError):
        return None


def _format_bytes(size_bytes: int) -> str:
    """Human-readable file size."""
    if size_bytes < 1024:
        return f"{size_bytes} B"
    elif size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    elif size_bytes < 1024 * 1024 * 1024:
        return f"{size_bytes / (1024 * 1024):.1f} MB"
    else:
        return f"{size_bytes / (1024 * 1024 * 1024):.1f} GB"


def _get_shap_importance(shap_values: dict) -> dict | None:
    """Extract SHAP feature importance from various storage formats."""
    if not shap_values or not isinstance(shap_values, dict):
        return None
    # Try standard keys
    for key in ("feature_importance", "top_features", "global"):
        val = shap_values.get(key)
        if val and isinstance(val, dict):
            return val
    return None


def _metric_label(key: str) -> str:
    """Human-readable metric name."""
    labels = {
        "accuracy": "Accuracy",
        "r2_score": "R² Score",
        "r2": "R² Score",
        "rmse": "RMSE",
        "mae": "MAE",
        "mse": "MSE",
        "f1": "F1 Score",
        "f1_score": "F1 Score",
        "precision": "Precision",
        "recall": "Recall",
        "roc_auc": "ROC AUC",
        "log_loss": "Log Loss",
        "mean_squared_error": "MSE",
        "mean_absolute_error": "MAE",
        "root_mean_squared_error": "RMSE",
    }
    return labels.get(key, key.replace("_", " ").title())


def _metric_interpretation(key: str, value: float, task: str) -> str:
    """One-line human interpretation of a metric value."""
    key_lower = key.lower()
    if key_lower in ("accuracy", "r2_score", "r2", "f1", "f1_score", "precision", "recall", "roc_auc"):
        if value >= 0.9:
            return "Excellent"
        elif value >= 0.8:
            return "Strong"
        elif value >= 0.7:
            return "Good"
        elif value >= 0.6:
            return "Fair"
        else:
            return "Needs improvement"
    elif key_lower in ("rmse", "mae", "mse", "mean_squared_error", "mean_absolute_error", "root_mean_squared_error", "log_loss"):
        return "Lower is better"
    return ""


# ── Chart generators ──────────────────────────────────────────────────

def _chart_missing_values(columns_info: list[dict]) -> io.BytesIO | None:
    cols_with_missing = [
        (c["name"], c.get("missing_pct", 0))
        for c in columns_info
        if c.get("missing_count", 0) > 0
    ]
    if not cols_with_missing:
        return None
    cols_with_missing.sort(key=lambda x: x[1], reverse=True)
    names = [x[0] for x in cols_with_missing[:12]]
    pcts = [x[1] for x in cols_with_missing[:12]]

    fig, ax = plt.subplots(figsize=(7, 3.5))
    fig.patch.set_facecolor("white")
    bars = ax.barh(names[::-1], pcts[::-1], color=MPL_COLORS[4], edgecolor="white", height=0.6)
    ax.set_xlabel("Missing %", fontsize=10, color="#5D6D7E")
    ax.set_title("Missing Values by Column", fontsize=13, fontweight="bold", color="#1B2A4A")
    ax.xaxis.set_major_formatter(mticker.PercentFormatter())
    for bar, pct in zip(bars, pcts[::-1]):
        ax.text(bar.get_width() + 0.3, bar.get_y() + bar.get_height()/2,
                f"{pct:.1f}%", va="center", fontsize=8, color="#5D6D7E")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#D5DBDB")
    ax.spines["bottom"].set_color("#D5DBDB")
    ax.tick_params(colors="#5D6D7E")
    fig.tight_layout()
    return _fig_to_bytes(fig)


def _chart_distributions(df: pd.DataFrame, num_cols: list[str]) -> io.BytesIO | None:
    cols = [c for c in num_cols if c in df.columns][:8]
    if not cols:
        return None
    n = len(cols)
    ncols_grid = min(4, n)
    nrows_grid = (n + ncols_grid - 1) // ncols_grid

    fig, axes = plt.subplots(nrows_grid, ncols_grid, figsize=(3.2 * ncols_grid, 2.8 * nrows_grid))
    fig.patch.set_facecolor("white")
    if n == 1:
        axes = np.array([axes])
    axes = np.atleast_2d(axes)

    for idx, col in enumerate(cols):
        r, c = divmod(idx, ncols_grid)
        ax = axes[r][c]
        data = pd.to_numeric(df[col], errors="coerce").dropna()
        if data.empty:
            ax.text(0.5, 0.5, "No data", ha="center", va="center", fontsize=9, color="#999")
        else:
            ax.hist(data, bins=min(30, max(10, len(data)//5)), color=MPL_COLORS[idx % len(MPL_COLORS)],
                    edgecolor="white", alpha=0.85)
            ax.axvline(data.mean(), color="#E74C3C", linewidth=1.2, linestyle="--",
                      label=f"mean={data.mean():.2f}", alpha=0.8)
            ax.legend(fontsize=7, loc="upper right", framealpha=0.8)
        ax.set_title(col[:18], fontsize=9, fontweight="bold", color="#2C3E50")
        ax.tick_params(labelsize=7, colors="#5D6D7E")
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        ax.spines["left"].set_color("#D5DBDB")
        ax.spines["bottom"].set_color("#D5DBDB")

    for idx in range(n, nrows_grid * ncols_grid):
        r, c = divmod(idx, ncols_grid)
        axes[r][c].set_visible(False)

    fig.suptitle("Feature Distributions", fontsize=14, fontweight="bold", color="#1B2A4A", y=1.01)
    fig.tight_layout()
    return _fig_to_bytes(fig)


def _chart_correlation_heatmap(df: pd.DataFrame, num_cols: list[str]) -> io.BytesIO | None:
    cols = [c for c in num_cols if c in df.columns][:10]
    if len(cols) < 2:
        return None
    corr = df[cols].corr()

    fig, ax = plt.subplots(figsize=(6, 5))
    fig.patch.set_facecolor("white")
    im = ax.imshow(corr.values, cmap="RdBu_r", vmin=-1, vmax=1, aspect="auto")
    ax.set_xticks(range(len(cols)))
    ax.set_yticks(range(len(cols)))
    ax.set_xticklabels(cols, rotation=45, ha="right", fontsize=8, color="#5D6D7E")
    ax.set_yticklabels(cols, fontsize=8, color="#5D6D7E")

    for i in range(len(cols)):
        for j in range(len(cols)):
            v = corr.values[i, j]
            color = "white" if abs(v) > 0.6 else "#2C3E50"
            ax.text(j, i, f"{v:.2f}", ha="center", va="center", fontsize=7, color=color)

    fig.colorbar(im, ax=ax, shrink=0.8, label="Correlation")
    ax.set_title("Feature Correlations", fontsize=13, fontweight="bold", color="#1B2A4A")
    fig.tight_layout()
    return _fig_to_bytes(fig)


def _chart_metrics(model_metrics: dict, task: str) -> io.BytesIO | None:
    if not model_metrics:
        return None

    display_metrics = {}
    for k, v in model_metrics.items():
        fv = _safe_num(v)
        if fv is not None:
            display_metrics[k] = fv
    if not display_metrics:
        return None

    names = [_metric_label(k) for k in list(display_metrics.keys())[:6]]
    values = list(display_metrics.values())[:6]

    fig, ax = plt.subplots(figsize=(7, 3))
    fig.patch.set_facecolor("white")
    colors = [MPL_COLORS[3] if v >= 0.7 else (MPL_COLORS[4] if v < 0.5 else MPL_COLORS[2]) for v in values]
    bars = ax.bar(names, values, color=colors, edgecolor="white", width=0.55, alpha=0.9)
    for bar, val in zip(bars, values):
        ax.text(bar.get_x() + bar.get_width()/2, bar.get_height() + 0.01,
                f"{val:.3f}", ha="center", fontsize=9, fontweight="bold", color="#2C3E50")
    ax.set_ylim(0, min(1.15, max(values) * 1.2 + 0.05))
    ax.set_ylabel("Score", fontsize=10, color="#5D6D7E")
    ax.set_title("Model Performance Metrics", fontsize=13, fontweight="bold", color="#1B2A4A")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#D5DBDB")
    ax.spines["bottom"].set_color("#D5DBDB")
    ax.tick_params(axis="x", labelsize=9, colors="#5D6D7E")
    ax.tick_params(axis="y", colors="#5D6D7E")
    fig.tight_layout()
    return _fig_to_bytes(fig)


def _chart_feature_importance(feature_importance: dict) -> io.BytesIO | None:
    if not feature_importance:
        return None

    items = [(k, abs(_safe_num(v) or 0)) for k, v in feature_importance.items()]
    items = [(k, v) for k, v in items if v > 0]
    if not items:
        return None
    items.sort(key=lambda x: x[1], reverse=True)
    items = items[:10]

    names = [x[0] for x in items][::-1]
    values = [x[1] for x in items][::-1]
    max_val = max(values) if values else 1
    norm_values = [v / max_val for v in values]

    fig, ax = plt.subplots(figsize=(7, 3.5))
    fig.patch.set_facecolor("white")
    bars = ax.barh(names, norm_values, color=MPL_COLORS[1], edgecolor="white", height=0.6, alpha=0.9)
    for bar, val in zip(bars, values):
        ax.text(bar.get_width() + 0.01, bar.get_y() + bar.get_height()/2,
                f"{val:.4f}", va="center", fontsize=8, color="#5D6D7E")
    ax.set_title("Feature Importance (Top 10)", fontsize=13, fontweight="bold", color="#1B2A4A")
    ax.set_xlabel("Relative Importance", fontsize=10, color="#5D6D7E")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#D5DBDB")
    ax.spines["bottom"].set_color("#D5DBDB")
    ax.tick_params(colors="#5D6D7E")
    fig.tight_layout()
    return _fig_to_bytes(fig)


def _chart_predictions_vs_actual(raw_df: pd.DataFrame, pred_df: pd.DataFrame,
                                  target_col: str) -> tuple[io.BytesIO | None, io.BytesIO | None]:
    scatter_buf = None
    residual_buf = None

    actual_col = None
    pred_col = None
    if target_col in raw_df.columns:
        actual_col = target_col
    for c in pred_df.columns:
        if c.startswith("output_") and "prediction" in c.lower():
            pred_col = c
            break
    if pred_col is None:
        for c in pred_df.columns:
            if c.startswith("output_"):
                pred_col = c
                break

    if actual_col and pred_col:
        actual = pd.to_numeric(raw_df[actual_col], errors="coerce").values
        pred = pd.to_numeric(pred_df[pred_col], errors="coerce").values
        min_len = min(len(actual), len(pred))
        actual = actual[:min_len]
        pred = pred[:min_len]
        mask = ~(np.isnan(actual) | np.isnan(pred))
        actual = actual[mask]
        pred = pred[mask]

        if len(actual) > 5:
            fig, ax = plt.subplots(figsize=(5, 4.5))
            fig.patch.set_facecolor("white")
            ax.scatter(actual, pred, alpha=0.4, s=15, color=MPL_COLORS[1], edgecolors="white", linewidth=0.3)
            lims = [min(actual.min(), pred.min()), max(actual.max(), pred.max())]
            ax.plot(lims, lims, "--", color="#E74C3C", linewidth=1.5, label="Perfect prediction", alpha=0.8)
            ax.set_xlabel("Actual", fontsize=10, color="#5D6D7E")
            ax.set_ylabel("Predicted", fontsize=10, color="#5D6D7E")
            ax.set_title("Predicted vs Actual", fontsize=13, fontweight="bold", color="#1B2A4A")
            ax.legend(fontsize=9, framealpha=0.8)
            ax.spines["top"].set_visible(False)
            ax.spines["right"].set_visible(False)
            ax.spines["left"].set_color("#D5DBDB")
            ax.spines["bottom"].set_color("#D5DBDB")
            ax.tick_params(colors="#5D6D7E")
            fig.tight_layout()
            scatter_buf = _fig_to_bytes(fig)

            residuals = actual - pred
            fig2, ax2 = plt.subplots(figsize=(5, 3))
            fig2.patch.set_facecolor("white")
            ax2.hist(residuals, bins=min(30, max(10, len(residuals)//5)),
                     color=MPL_COLORS[2], edgecolor="white", alpha=0.85)
            ax2.axvline(0, color="#E74C3C", linewidth=1.5, linestyle="--", alpha=0.8)
            ax2.set_xlabel("Residual", fontsize=10, color="#5D6D7E")
            ax2.set_ylabel("Count", fontsize=10, color="#5D6D7E")
            ax2.set_title("Residual Distribution", fontsize=13, fontweight="bold", color="#1B2A4A")
            ax2.spines["top"].set_visible(False)
            ax2.spines["right"].set_visible(False)
            ax2.spines["left"].set_color("#D5DBDB")
            ax2.spines["bottom"].set_color("#D5DBDB")
            ax2.tick_params(colors="#5D6D7E")
            fig2.tight_layout()
            residual_buf = _fig_to_bytes(fig2)

    return scatter_buf, residual_buf


def _chart_shap(shap_values: dict) -> io.BytesIO | None:
    importance = _get_shap_importance(shap_values)
    if not importance:
        return None

    items = [(k, abs(_safe_num(v) or 0)) for k, v in importance.items()]
    items = [(k, v) for k, v in items if v > 0]
    if not items:
        return None
    items.sort(key=lambda x: x[1], reverse=True)
    items = items[:10]

    names = [x[0] for x in items][::-1]
    values = [x[1] for x in items][::-1]

    fig, ax = plt.subplots(figsize=(7, 3.5))
    fig.patch.set_facecolor("white")
    ax.barh(names, values, color=MPL_COLORS[3], edgecolor="white", height=0.6, alpha=0.9)
    for i, (name, val) in enumerate(zip(names, values)):
        ax.text(val + max(values)*0.01, i, f"{val:.4f}", va="center", fontsize=8, color="#5D6D7E")
    ax.set_title("SHAP Feature Impact (Top 10)", fontsize=13, fontweight="bold", color="#1B2A4A")
    ax.set_xlabel("Mean |SHAP value|", fontsize=10, color="#5D6D7E")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#D5DBDB")
    ax.spines["bottom"].set_color("#D5DBDB")
    ax.tick_params(colors="#5D6D7E")
    fig.tight_layout()
    return _fig_to_bytes(fig)


# ── Slide builders ────────────────────────────────────────────────────

def _slide_title(prs: Presentation, ds_name: str, model_name: str | None,
                 row_count: int | None, column_count: int | None, task: str | None):
    slide = prs.slides.add_slide(prs.slide_layouts[6])  # blank

    bg = slide.shapes.add_shape(1, Inches(0), Inches(0), SLIDE_W, SLIDE_H)
    bg.fill.solid()
    bg.fill.fore_color.rgb = C_DARK
    bg.line.fill.background()

    accent = slide.shapes.add_shape(1, Inches(0), Inches(3.2), SLIDE_W, Inches(0.06))
    accent.fill.solid()
    accent.fill.fore_color.rgb = C_LIGHT
    accent.line.fill.background()

    txBox = slide.shapes.add_textbox(Inches(1.5), Inches(1.6), Inches(10), Inches(1.2))
    tf = txBox.text_frame
    p = tf.paragraphs[0]
    p.text = ds_name
    p.font.size = Pt(40)
    p.font.bold = True
    p.font.color.rgb = C_WHITE
    p.alignment = PP_ALIGN.CENTER

    subtitle_parts = []
    if row_count and column_count:
        subtitle_parts.append(f"{row_count:,} rows × {column_count} columns")
    if task:
        subtitle_parts.append(f"{task.title()} Analysis")
    subtitle = " · ".join(subtitle_parts) if subtitle_parts else "Machine Learning Analysis Report"

    txBox2 = slide.shapes.add_textbox(Inches(1.5), Inches(3.5), Inches(10), Inches(0.6))
    tf2 = txBox2.text_frame
    p2 = tf2.paragraphs[0]
    p2.text = subtitle
    p2.font.size = Pt(18)
    p2.font.color.rgb = C_LIGHT
    p2.alignment = PP_ALIGN.CENTER

    if model_name:
        txBox3 = slide.shapes.add_textbox(Inches(1.5), Inches(4.3), Inches(10), Inches(0.5))
        tf3 = txBox3.text_frame
        p3 = tf3.paragraphs[0]
        p3.text = f"Model: {model_name}"
        p3.font.size = Pt(14)
        p3.font.color.rgb = RGBColor(0xBB, 0xBB, 0xBB)
        p3.alignment = PP_ALIGN.CENTER

    txBox4 = slide.shapes.add_textbox(Inches(1.5), Inches(5.2), Inches(10), Inches(0.4))
    tf4 = txBox4.text_frame
    p4 = tf4.paragraphs[0]
    p4.text = datetime.now().strftime("%B %d, %Y")
    p4.font.size = Pt(12)
    p4.font.color.rgb = RGBColor(0x99, 0x99, 0x99)
    p4.alignment = PP_ALIGN.CENTER


def _slide_executive_summary(prs: Presentation, dataset, model, profile: dict, slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Executive Summary")
    _add_slide_number(slide, slide_num)

    # Stat cards row
    row_count = dataset.row_count or 0
    col_count = dataset.column_count or 0
    file_size = _format_bytes(dataset.file_size_bytes or 0)

    _add_stat_card(slide, 0.5, 1.3, "ROWS", f"{row_count:,}")
    _add_stat_card(slide, 3.5, 1.3, "COLUMNS", str(col_count))
    _add_stat_card(slide, 6.5, 1.3, "FORMAT", (dataset.file_format or "csv").upper())
    _add_stat_card(slide, 9.5, 1.3, "FILE SIZE", file_size)

    # Quality score card
    quality_score = None
    if profile:
        q = profile.get("missing_summary", {})
        missing_pct = q.get("overall_missing_pct", 0)
        quality_score = max(0, 100 - missing_pct * 2)

    if quality_score is not None:
        score_color = C_ACCENT if quality_score >= 80 else (C_GOLD if quality_score >= 60 else C_WARN)
        rating = "Excellent" if quality_score >= 90 else "Good" if quality_score >= 75 else "Fair" if quality_score >= 60 else "Poor"
        _add_stat_card(slide, 0.5, 2.9, "DATA QUALITY", f"{quality_score:.0f}/100", color=score_color)
        _add_text(slide, rating, 0.7, 4.1, 2.4, 0.3, size=10, bold=True, color=score_color)

    # Model card
    if model:
        _add_card(slide, 3.5, 2.9, 9.3, 2.0)
        _add_text(slide, "MODEL DETAILS", 3.7, 3.0, 8, 0.3, size=10, bold=True, color=C_DARK_GRAY)
        details = [
            f"Algorithm: {model.algorithm}",
            f"Task: {model.task.value.title() if model.task else 'N/A'}",
            f"Target: {model.target_column}",
        ]
        if model.metrics:
            for k, v in list(model.metrics.items())[:3]:
                fv = _safe_num(v)
                interp = _metric_interpretation(k, fv, model.task.value if model.task else "")
                details.append(f"{_metric_label(k)}: {fv:.4f} ({interp})" if fv is not None else f"{k}: {v}")
        y_detail = 3.4
        for d in details:
            _add_text(slide, d, 3.9, y_detail, 8.5, 0.3, size=10, color=C_BLACK)
            y_detail += 0.3

    # AI Summary
    ai = dataset.ai_summary or {}
    summary_text = ai.get("summary", "")
    if summary_text:
        _add_card(slide, 0.5, 5.2, 12.3, 2.0)
        _add_text(slide, "AI SUMMARY", 0.7, 5.3, 11, 0.3, size=10, bold=True, color=C_DARK_GRAY)
        txBox = slide.shapes.add_textbox(Inches(0.7), Inches(5.7), Inches(11.8), Inches(1.4))
        tf = txBox.text_frame
        tf.word_wrap = True
        for line in summary_text.split("\n")[:6]:
            p = tf.add_paragraph()
            p.text = line
            p.font.size = Pt(10)
            p.font.color.rgb = C_BLACK
            p.space_after = Pt(3)


def _slide_dataset_overview(prs: Presentation, profile: dict, slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Dataset Overview")
    _add_subtitle(slide, "Column schema, data types, and basic statistics")
    _add_slide_number(slide, slide_num)

    columns_info = profile.get("columns", [])
    if not columns_info:
        _add_text(slide, "No profile data available", 1, 2, 10, 1, size=14, color=C_GRAY)
        return

    headers = ["Column", "Type", "Missing%", "Unique", "Min", "Max", "Mean"]
    rows = []
    for c in columns_info[:25]:
        rows.append([
            c.get("name", "?"),
            c.get("dtype", "?")[:12],
            f"{c.get('missing_pct', 0):.1f}%",
            str(c.get("unique_count", "—")),
            f"{c.get('min', '—')}" if c.get("min") is not None else "—",
            f"{c.get('max', '—')}" if c.get("max") is not None else "—",
            f"{c.get('mean', '—'):.2f}" if c.get("mean") is not None else "—",
        ])

    _add_table(slide, headers, rows, 0.4, 1.5, 12.5, row_h=0.3, font_size=9)

    stats = profile.get("statistics", {})
    dup_count = profile.get("duplicate_rows", 0)
    dup_pct = (dup_count / (sum(1 for _ in columns_info) or 1)) * 100 if dup_count else 0
    dup_note = f" ({dup_pct:.1f}% of rows)" if dup_count else ""
    _add_text(slide,
              f"Numeric: {stats.get('numeric_columns', 0)}  |  "
              f"Categorical: {stats.get('categorical_columns', 0)}  |  "
              f"Datetime: {stats.get('datetime_columns', 0)}  |  "
              f"Duplicates: {dup_count:,}{dup_note}",
              0.6, 7.0, 12, 0.3, size=10, color=C_DARK_GRAY, align=PP_ALIGN.LEFT)


def _slide_data_quality(prs: Presentation, profile: dict, cleaning_report: dict | None, slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Data Quality")
    _add_subtitle(slide, "Missing values, outliers, and data issues")
    _add_slide_number(slide, slide_num)

    columns_info = profile.get("columns", [])
    missing_chart = _chart_missing_values(columns_info)

    if missing_chart:
        slide.shapes.add_picture(missing_chart, Inches(0.4), Inches(1.5), Inches(6.5), Inches(3.5))

    ms = profile.get("missing_summary", {})
    missing_cols = ms.get("columns_with_missing", [])
    missing_pct = ms.get("overall_missing_pct", 0)
    dup_count = profile.get("duplicate_rows", 0)

    summary_text = f"{len(missing_cols)} columns have missing data ({missing_pct:.1f}% overall)"
    if dup_count:
        summary_text += f" · {dup_count:,} duplicate rows"
    _add_text(slide, summary_text, 0.6, 5.1, 12, 0.3, size=10, color=C_DARK_GRAY)

    rows = [
        ["Total Cells", f"{ms.get('total_cells', 0):,}"],
        ["Total Missing", f"{ms.get('total_missing', 0):,}"],
        ["Overall Missing %", f"{missing_pct:.2f}%"],
        ["Columns with Missing", str(len(missing_cols))],
        ["Duplicate Rows", f"{dup_count:,}"],
    ]

    if cleaning_report:
        outliers = cleaning_report.get("outliers", [])
        if outliers:
            rows.append(["Columns with Outliers", str(len(outliers))])
            for o in outliers[:3]:
                rows.append([f"  {o.get('column', '?')}", f"{o.get('count', 0):,} outliers"])

    _add_table(slide, ["Metric", "Value"], rows, 7.5, 1.5, 5.3, row_h=0.35, font_size=10)

    outliers_chart_data = []
    for c in columns_info:
        if c.get("outlier_count", 0) > 0:
            outliers_chart_data.append((c["name"], c["outlier_count"]))
    if outliers_chart_data:
        outliers_chart_data.sort(key=lambda x: x[1], reverse=True)
        names = [x[0] for x in outliers_chart_data[:10]][::-1]
        counts = [x[1] for x in outliers_chart_data[:10]][::-1]
        fig, ax = plt.subplots(figsize=(5, 2.5))
        fig.patch.set_facecolor("white")
        ax.barh(names, counts, color=MPL_COLORS[4], edgecolor="white", height=0.6, alpha=0.9)
        ax.set_title("Outlier Counts", fontsize=11, fontweight="bold", color="#1B2A4A")
        ax.set_xlabel("Count", fontsize=9, color="#5D6D7E")
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        ax.spines["left"].set_color("#D5DBDB")
        ax.spines["bottom"].set_color("#D5DBDB")
        ax.tick_params(colors="#5D6D7E")
        fig.tight_layout()
        buf = _fig_to_bytes(fig)
        slide.shapes.add_picture(buf, Inches(0.4), Inches(5.5), Inches(5.5), Inches(2.0))


def _slide_distributions(prs: Presentation, df: pd.DataFrame, num_cols: list[str], slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Feature Distributions")
    _add_subtitle(slide, "How your key numeric features are spread across the data")
    _add_slide_number(slide, slide_num)

    chart = _chart_distributions(df, num_cols)
    if chart:
        slide.shapes.add_picture(chart, Inches(0.3), Inches(1.5), Inches(12.7), Inches(5.8))
    else:
        _add_text(slide, "No numeric columns to visualize", 1, 3, 10, 1, size=14, color=C_GRAY)


def _slide_correlations(prs: Presentation, df: pd.DataFrame, num_cols: list[str], slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Feature Correlations")
    _add_subtitle(slide, "How features relate to each other — strong links can boost or confuse your model")
    _add_slide_number(slide, slide_num)

    chart = _chart_correlation_heatmap(df, num_cols)
    if chart:
        slide.shapes.add_picture(chart, Inches(3.3), Inches(1.3), Inches(6.5), Inches(5.8))
    else:
        _add_text(slide, "Need at least 2 numeric columns for correlation analysis", 1, 3, 10, 1, size=14, color=C_GRAY)

    if num_cols:
        high_corr = []
        corr_data = df[num_cols[:10]].corr() if len(num_cols) >= 2 else None
        if corr_data is not None:
            for i in range(len(corr_data.columns)):
                for j in range(i + 1, len(corr_data.columns)):
                    v = corr_data.iloc[i, j]
                    if abs(v) > 0.5:
                        high_corr.append((corr_data.columns[i], corr_data.columns[j], v))
            high_corr.sort(key=lambda x: abs(x[2]), reverse=True)
            if high_corr:
                _add_text(slide, "Notable Correlations", 0.6, 1.5, 3, 0.3, size=11, bold=True, color=C_DARK)
                _add_text(slide, "These feature pairs are strongly related — the model may weight them similarly",
                         0.6, 1.85, 3, 0.3, size=9, color=C_DARK_GRAY)
                corr_rows = [[a, b, f"{v:.3f}"] for a, b, v in high_corr[:8]]
                _add_table(slide, ["Feature 1", "Feature 2", "r"], corr_rows, 0.4, 2.3, 3.2, row_h=0.3, font_size=9)
            else:
                _add_text(slide, "No strong correlations found — features are mostly independent",
                         0.6, 1.8, 3, 0.6, size=10, color=C_DARK_GRAY)
        else:
            _add_text(slide, "Not enough numeric data for correlation analysis",
                     0.6, 1.8, 3, 0.6, size=10, color=C_DARK_GRAY)


def _slide_model_overview(prs: Presentation, model, features: list[str], slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Model Overview")
    _add_subtitle(slide, "How the model was built and what it learned from")
    _add_slide_number(slide, slide_num)

    rows = [
        ["Name", model.name],
        ["Version", str(model.version)],
        ["Task", model.task.value.title() if model.task else "—"],
        ["Algorithm", model.algorithm],
        ["Framework", model.framework],
        ["Target Column", model.target_column],
        ["Status", model.status.value.title() if model.status else "—"],
        ["Created", model.created_at.strftime("%Y-%m-%d %H:%M") if model.created_at else "—"],
    ]
    if model.best_model_name:
        rows.append(["Best Model (AutoML)", model.best_model_name])
    if model.ensemble_models:
        rows.append(["Ensemble Size", str(len(model.ensemble_models))])

    _add_table(slide, ["Field", "Value"], rows, 0.6, 1.5, 5.5, row_h=0.35, font_size=10)

    if features:
        _add_text(slide, "Features Used in Training", 7.0, 1.5, 5.5, 0.3, size=11, bold=True, color=C_DARK)
        _add_text(slide, f"{len(features)} features fed to the model",
                 7.0, 1.85, 5.5, 0.3, size=9, color=C_DARK_GRAY)
        txBox = slide.shapes.add_textbox(Inches(7.0), Inches(2.3), Inches(5.5), Inches(4.0))
        tf = txBox.text_frame
        tf.word_wrap = True
        for feat in features[:18]:
            p = tf.add_paragraph()
            p.text = f"  {feat}"
            p.font.size = Pt(10)
            p.font.color.rgb = C_BLACK
            p.space_after = Pt(2)

    if model.hyperparameters:
        _add_text(slide, "Hyperparameters", 7.0, 5.5, 5.5, 0.3, size=10, bold=True, color=C_DARK)
        hp_text = ", ".join(f"{k}={v}" for k, v in list(model.hyperparameters.items())[:8])
        _add_text(slide, hp_text, 7.0, 5.9, 5.5, 1.0, size=10, color=C_DARK_GRAY)


def _slide_model_performance(prs: Presentation, model, slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Model Performance")
    _add_subtitle(slide, "How well the model makes predictions")
    _add_slide_number(slide, slide_num)

    metrics = model.metrics or {}
    chart = _chart_metrics(metrics, model.task.value if model.task else "")

    if chart:
        slide.shapes.add_picture(chart, Inches(0.4), Inches(1.5), Inches(7.5), Inches(3.5))

    if metrics:
        rows = []
        for k, v in list(metrics.items())[:8]:
            fv = _safe_num(v)
            if fv is not None:
                interp = _metric_interpretation(k, fv, model.task.value if model.task else "")
                rows.append([_metric_label(k), f"{fv:.4f}", interp])
            else:
                rows.append([_metric_label(k), str(v), ""])
        _add_table(slide, ["Metric", "Value", "Assessment"], rows, 8.2, 1.5, 4.6, row_h=0.35, font_size=10)
    else:
        _add_text(slide, "No metrics recorded for this model", 1, 3, 10, 1, size=14, color=C_GRAY)

    if model.automl_details:
        _add_text(slide, "AutoML Configuration", 0.6, 5.3, 12, 0.3, size=11, bold=True, color=C_DARK)
        automl_items = []
        for k, v in list(model.automl_details.items())[:6]:
            automl_items.append(f"{k}: {v}")
        _add_text(slide, " · ".join(automl_items), 0.6, 5.7, 12, 0.8, size=10, color=C_DARK_GRAY)


def _slide_feature_importance(prs: Presentation, feature_importance: dict | None, slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Feature Importance")
    _add_subtitle(slide, "Which features had the biggest influence on the model's decisions")
    _add_slide_number(slide, slide_num)

    chart = _chart_feature_importance(feature_importance)
    if chart:
        slide.shapes.add_picture(chart, Inches(0.4), Inches(1.5), Inches(7.5), Inches(5.5))
    else:
        _add_text(slide, "No feature importance data available", 1, 3, 10, 1, size=14, color=C_GRAY)

    if feature_importance:
        items = sorted(feature_importance.items(), key=lambda x: abs(_safe_num(x[1]) or 0), reverse=True)[:10]
        rows = [[k, f"{_safe_num(v):.4f}" if _safe_num(v) is not None else str(v)] for k, v in items]
        _add_table(slide, ["Feature", "Importance"], rows, 8.5, 1.5, 4.3, row_h=0.35, font_size=10)


def _slide_predictions(prs: Presentation, scatter_buf: io.BytesIO | None,
                       residual_buf: io.BytesIO | None, pred_count: int, slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Predictions vs Actual")
    _add_subtitle(slide, f"{pred_count:,} predictions compared against ground truth")
    _add_slide_number(slide, slide_num)

    if scatter_buf:
        slide.shapes.add_picture(scatter_buf, Inches(0.4), Inches(1.5), Inches(6), Inches(5.2))
    else:
        _add_text(slide, "No prediction data with matching actual values", 1, 3, 10, 1, size=14, color=C_GRAY)

    if residual_buf:
        slide.shapes.add_picture(residual_buf, Inches(7), Inches(1.5), Inches(5.8), Inches(3.5))

    if scatter_buf:
        _add_text(slide, "Points close to the diagonal line indicate accurate predictions",
                 0.4, 6.8, 6, 0.3, size=9, color=C_DARK_GRAY)
    if residual_buf:
        _add_text(slide, "Residuals centered around zero suggest unbiased predictions",
                 7, 5.1, 5.8, 0.3, size=9, color=C_DARK_GRAY)


def _slide_shap(prs: Presentation, shap_values: dict | None, slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "SHAP Analysis")
    _add_subtitle(slide, "How each feature pushes predictions up or down — the 'why' behind the model")
    _add_slide_number(slide, slide_num)

    importance = _get_shap_importance(shap_values)
    chart = _chart_shap(shap_values)

    if chart:
        slide.shapes.add_picture(chart, Inches(0.4), Inches(1.5), Inches(7.5), Inches(5.5))
    else:
        _add_text(slide, "No SHAP explanation data available for this model", 1, 3, 10, 1, size=14, color=C_GRAY)

    if importance:
        items = sorted(importance.items(), key=lambda x: abs(_safe_num(x[1]) or 0), reverse=True)[:10]
        rows = [[k, f"{_safe_num(v):.4f}" if _safe_num(v) is not None else str(v)] for k, v in items]
        _add_table(slide, ["Feature", "Mean |SHAP|"], rows, 8.5, 1.5, 4.3, row_h=0.35, font_size=10)
        _add_text(slide, "Higher values = more influence on the model's output",
                 8.5, 5.5, 4.3, 0.3, size=9, color=C_DARK_GRAY)


def _slide_conclusions(prs: Presentation, dataset, model, profile: dict, slide_num: int):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, "Conclusions & Recommendations")
    _add_slide_number(slide, slide_num)

    findings = []
    recommendations = []
    ms = profile.get("missing_summary", {})
    missing_pct = ms.get("overall_missing_pct", 0)
    dup_count = profile.get("duplicate_rows", 0)

    # Data quality findings
    if missing_pct > 20:
        findings.append(f"Critical: {missing_pct:.1f}% of values are missing — this will significantly impact model reliability.")
        recommendations.append("Address missing data through imputation or feature removal before production use.")
    elif missing_pct > 5:
        findings.append(f"Data quality note: {missing_pct:.1f}% of values are missing across the dataset.")
        recommendations.append("Review missing data patterns — some columns may need imputation or exclusion.")
    else:
        findings.append(f"Data quality is strong — only {missing_pct:.1f}% missing values.")

    if dup_count > 0:
        total_rows = dataset.row_count or 1
        dup_pct = (dup_count / total_rows) * 100
        if dup_pct > 5:
            findings.append(f"{dup_count:,} duplicate rows ({dup_pct:.1f}%) — this can skew model training.")
            recommendations.append("Remove duplicates before retraining to improve model accuracy.")
        elif dup_count > 0:
            findings.append(f"{dup_count:,} duplicate rows detected ({dup_pct:.1f}%) — minimal impact.")

    # Model performance findings
    if model and model.metrics:
        metrics = model.metrics
        acc = _safe_num(metrics.get("accuracy")) or _safe_num(metrics.get("r2_score"))
        if acc is not None:
            if acc >= 0.9:
                findings.append(f"Strong model performance — {acc:.1%} accuracy/R². The model captures patterns well.")
                recommendations.append("Ready for validation testing. Consider cross-validation to confirm robustness.")
            elif acc >= 0.7:
                findings.append(f"Moderate model performance — {acc:.1%} accuracy/R². Solid, but room to improve.")
                recommendations.append("Try feature engineering, hyperparameter tuning, or a different algorithm.")
            elif acc >= 0.5:
                findings.append(f"Below-average performance — {acc:.1%} accuracy/R². The model struggles to learn patterns.")
                recommendations.append("Consider more training data, different features, or a simpler model.")
            else:
                findings.append(f"Weak performance — {acc:.1%} accuracy/R². The model is not learning effectively.")
                recommendations.append("Fundamental issues: check data quality, feature selection, or try a different approach.")

    # Feature importance findings
    if model and model.feature_importance:
        top_feat = max(model.feature_importance.items(), key=lambda x: abs(_safe_num(x[1]) or 0), default=None)
        if top_feat:
            findings.append(f"Most influential feature: '{top_feat[0]}' — this drives the model's predictions the most.")

    # AutoML findings
    if model and model.best_model_name:
        findings.append(f"AutoML selected '{model.best_model_name}' as the best algorithm from automated search.")

    # General recommendations (only if none added yet)
    if not recommendations:
        recommendations = [
            "Monitor model performance over time for data drift.",
            "Re-train periodically with fresh data to maintain accuracy.",
        ]

    y = 1.3
    _add_text(slide, "Key Findings", 0.6, y, 12, 0.3, size=14, bold=True, color=C_DARK)
    y += 0.45
    if findings:
        for f in findings[:5]:
            _add_text(slide, f"  {f}", 0.8, y, 11.5, 0.4, size=11, color=C_BLACK)
            y += 0.4
    else:
        _add_text(slide, "  No significant issues detected.", 0.8, y, 11.5, 0.3, size=11, color=C_GRAY)
        y += 0.4

    y += 0.3
    _add_text(slide, "Next Steps", 0.6, y, 12, 0.3, size=14, bold=True, color=C_DARK)
    y += 0.45
    for r in recommendations[:5]:
        _add_text(slide, f"  {r}", 0.8, y, 11.5, 0.4, size=11, color=C_BLACK)
        y += 0.4


# ── AI narrative slides ───────────────────────────────────────────────
# The LLM never produces code. It returns a small JSON narrative; we keep only
# plain strings from the expected keys, cap their size, and lay them out in
# slides we build ourselves. Text in a pptx text box is inert, so the worst a
# hostile or broken LLM response can do is put odd sentences on a slide.

AI_NARRATIVE_LIST_KEYS = ("key_findings", "model_insights", "recommendations")
_AI_MAX_ITEMS = 6
_AI_MAX_ITEM_CHARS = 280
_AI_MAX_HEADLINE_CHARS = 140
_AI_MAX_SUMMARY_CHARS = 600


def _clean_ai_text(value: Any, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    # Drop control characters (python-pptx rejects most of them) and squash
    # whitespace so one item stays on its line.
    text = "".join(ch if ch.isprintable() else " " for ch in value)
    text = " ".join(text.split())
    if not text:
        return None
    if len(text) > limit:
        text = text[: limit - 1].rstrip() + "…"
    return text


def sanitize_ai_narrative(raw: Any) -> dict | None:
    """Validate an LLM narrative. Returns None unless it has usable content."""
    if not isinstance(raw, dict):
        return None
    narrative: dict = {
        "headline": _clean_ai_text(raw.get("headline"), _AI_MAX_HEADLINE_CHARS),
        "summary": _clean_ai_text(raw.get("summary"), _AI_MAX_SUMMARY_CHARS),
    }
    for key in AI_NARRATIVE_LIST_KEYS:
        items = raw.get(key)
        cleaned: list[str] = []
        if isinstance(items, list):
            for item in items:
                text = _clean_ai_text(item, _AI_MAX_ITEM_CHARS)
                if text:
                    cleaned.append(text)
                if len(cleaned) == _AI_MAX_ITEMS:
                    break
        narrative[key] = cleaned
    has_content = narrative["summary"] or any(narrative[k] for k in AI_NARRATIVE_LIST_KEYS)
    return narrative if has_content else None


def _add_bullets(slide, heading: str, items: list[str], left: float, top: float, width: float) -> float:
    _add_text(slide, heading, left, top, width, 0.3, size=14, bold=True, color=C_DARK)
    y = top + 0.45
    for item in items:
        lines = max(1, len(textwrap.wrap(item, width=int(width * 11))))
        height = 0.3 * lines + 0.1
        _add_text(slide, f"•  {item}", left + 0.2, y, width - 0.2, height, size=11, color=C_BLACK)
        y += height
    return y


def _slides_ai_narrative(prs: Presentation, narrative: dict, first_slide_num: int) -> None:
    """Two slides: summary + findings, then model insights + recommendations."""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _add_title_bar(slide, narrative.get("headline") or "AI Insights")
    _add_subtitle(slide, "Written by the AI assistant from the dataset profile and model metrics")
    _add_slide_number(slide, first_slide_num)
    y = 1.6
    if narrative.get("summary"):
        lines = max(1, len(textwrap.wrap(narrative["summary"], width=130)))
        _add_card(slide, 0.6, y, 12.1, 0.35 * lines + 0.4)
        _add_text(slide, narrative["summary"], 0.8, y + 0.15, 11.7, 0.35 * lines, size=12, color=C_BLACK)
        y += 0.35 * lines + 0.7
    if narrative.get("key_findings"):
        _add_bullets(slide, "Key Findings", narrative["key_findings"], 0.6, y, 12.1)

    if narrative.get("model_insights") or narrative.get("recommendations"):
        slide = prs.slides.add_slide(prs.slide_layouts[6])
        _add_title_bar(slide, "AI Recommendations")
        _add_subtitle(slide, "Suggestions from the AI assistant — review before acting on them")
        _add_slide_number(slide, first_slide_num + 1)
        if narrative.get("model_insights"):
            _add_bullets(slide, "Model Insights", narrative["model_insights"], 0.6, 1.6, 5.9)
        if narrative.get("recommendations"):
            _add_bullets(slide, "Recommended Next Steps", narrative["recommendations"], 6.8, 1.6, 5.9)


def build_presentation(
    dataset_name: str,
    file_format: str,
    file_size_bytes: int,
    row_count: int | None,
    column_count: int | None,
    profile: dict | None,
    cleaning_report: dict | None,
    ai_summary: dict | None,
    raw_df: pd.DataFrame,
    model_name: str,
    model_task: str,
    model_algorithm: str,
    model_framework: str,
    model_target: str,
    model_features: list[str],
    model_metrics: dict,
    model_feature_importance: dict | None,
    model_shap_values: dict | None,
    model_hyperparameters: dict,
    model_created_at: str | None,
    model_automl_details: dict | None,
    model_best_model_name: str | None,
    model_ensemble_models: list | None,
    predictions: list[dict],
    ai_narrative: dict | None = None,
) -> io.BytesIO:
    """Build the 12-slide analysis PPTX (plus AI narrative slides when given)."""

    prs = Presentation()
    prs.slide_width = SLIDE_W
    prs.slide_height = SLIDE_H

    profile = profile or {}
    columns_info = profile.get("columns", [])
    num_cols = [c["name"] for c in columns_info
                if c.get("dtype", "").startswith(("int", "float")) and c["name"] in raw_df.columns]

    # Sample large DataFrames for charting (keep full data for tables/stats)
    MAX_CHART_ROWS = 5000
    chart_df = raw_df.sample(n=MAX_CHART_ROWS, random_state=42) if len(raw_df) > MAX_CHART_ROWS else raw_df

    pred_df = pd.DataFrame(predictions) if predictions else pd.DataFrame()

    # Slide 1: Title
    _slide_title(prs, dataset_name, model_name, row_count, column_count, model_task)

    # Slide 2: Executive Summary
    class _DS:
        pass
    ds_stub = _DS()
    ds_stub.name = dataset_name
    ds_stub.row_count = row_count
    ds_stub.column_count = column_count
    ds_stub.file_format = file_format
    ds_stub.file_size_bytes = file_size_bytes
    ds_stub.ai_summary = ai_summary

    class _Model:
        pass
    m_stub = _Model()
    m_stub.name = model_name
    m_stub.version = 1
    m_stub.task = type("T", (), {"value": model_task})()
    m_stub.algorithm = model_algorithm
    m_stub.framework = model_framework
    m_stub.target_column = model_target
    m_stub.metrics = model_metrics
    m_stub.feature_importance = model_feature_importance
    m_stub.shap_values = model_shap_values
    m_stub.hyperparameters = model_hyperparameters
    m_stub.status = type("S", (), {"value": "completed"})()
    m_stub.created_at = type("D", (), {
        "isoformat": lambda self: model_created_at or "",
        "strftime": lambda self, fmt: (model_created_at or "")[:16],
    })()
    m_stub.class_names = None
    m_stub.best_model_name = model_best_model_name
    m_stub.ensemble_models = model_ensemble_models
    m_stub.automl_details = model_automl_details

    _slide_executive_summary(prs, ds_stub, m_stub, profile, 2)

    # Slide 3: Dataset Overview
    _slide_dataset_overview(prs, profile, 3)

    # Slide 4: Data Quality
    _slide_data_quality(prs, profile, cleaning_report, 4)

    # Slide 5: Feature Distributions
    _slide_distributions(prs, chart_df, num_cols, 5)

    # Slide 6: Correlations
    _slide_correlations(prs, chart_df, num_cols, 6)

    # Slide 7: Model Overview
    _slide_model_overview(prs, m_stub, model_features, 7)

    # Slide 8: Model Performance
    m_stub.automl_details = model_automl_details
    _slide_model_performance(prs, m_stub, 8)

    # Slide 9: Feature Importance
    _slide_feature_importance(prs, model_feature_importance, 9)

    # Slide 10: Predictions vs Actual
    scatter_buf, residual_buf = _chart_predictions_vs_actual(chart_df, pred_df, model_target)
    _slide_predictions(prs, scatter_buf, residual_buf, len(predictions), 10)

    # Slide 11: SHAP Analysis
    _slide_shap(prs, model_shap_values, 11)

    # Slide 12: Conclusions
    class _FullModel(_Model):
        pass
    fm = _FullModel()
    fm.name = model_name
    fm.task = m_stub.task
    fm.metrics = model_metrics
    fm.feature_importance = model_feature_importance
    fm.shap_values = model_shap_values
    fm.best_model_name = model_best_model_name
    _slide_conclusions(prs, ds_stub, fm, profile, 12)

    # Slides 13-14: optional AI narrative (validated text only)
    if ai_narrative:
        _slides_ai_narrative(prs, ai_narrative, 13)

    buf = io.BytesIO()
    _brand_fonts(prs)
    prs.save(buf)
    buf.seek(0)
    return buf


def _brand_fonts(prs: Presentation) -> None:
    """Every run in the brand typeface (Inter; PowerPoint substitutes a sans where it isn't installed)."""
    def runs(shape):
        if shape.has_text_frame:
            for p in shape.text_frame.paragraphs:
                yield from p.runs
        if getattr(shape, "has_table", False) and shape.has_table:
            for row in shape.table.rows:
                for cell in row.cells:
                    for p in cell.text_frame.paragraphs:
                        yield from p.runs
        if shape.shape_type == 6:  # group
            for sub in shape.shapes:
                yield from runs(sub)

    for slide in prs.slides:
        for shape in slide.shapes:
            for run in runs(shape):
                run.font.name = "Inter"
