"""Statistical tests, A/B analysis, sample sizes and paired model comparison.

Every result says what was tested, the test used and why, the p-value, an effect size
with its meaning, a confidence interval where one exists, the assumptions checked, and
one plain-language sentence. Nothing here reads files or the database: callers pass
pandas Series / numbers.

Choice of test (``compare``):

* number by 2 groups: Welch's t-test (no equal-variance assumption) with the mean
  difference's 95% CI and Hedges' g; Mann-Whitney U (rank-biserial r) alongside.
  The recommended one is Welch unless a group is small (< 30) and clearly non-normal
  (Shapiro-Wilk p < 0.05), then Mann-Whitney.
* number by 3+ groups: Welch's ANOVA (Alexander-Govern) and Kruskal-Wallis, eta² /
  epsilon², then pairwise Welch or Mann-Whitney tests with Holm's correction.
* category by category: chi-square test of independence (Fisher's exact test for a
  2×2 table with an expected count under 5), Cramér's V, and the cells that drive it.
* number by number: Pearson (95% CI by Fisher's z) and Spearman.
"""
from __future__ import annotations

import math
from itertools import combinations

import numpy as np
import pandas as pd
from scipy import stats

ALPHA = 0.05
SEED = 42
MAX_GROUPS = 20


class StatsError(ValueError):
    """The data can't support the requested test."""


def _f(v) -> float | None:
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def _evidence(p: float | None) -> str:
    if p is None:
        return "no result"
    if p < 0.001:
        return "very strong evidence"
    if p < 0.01:
        return "strong evidence"
    if p < ALPHA:
        return "evidence"
    if p < 0.1:
        return "weak evidence"
    return "no evidence"


def _size_word(value: float | None, small: float, medium: float, large: float) -> str:
    if value is None:
        return "unknown"
    v = abs(value)
    return "large" if v >= large else "medium" if v >= medium else "small" if v >= small else "negligible"


def _fmt(v: float | None, digits: int = 3) -> str:
    return "—" if v is None else f"{v:.{digits}g}"


def holm(pvalues: list[float]) -> list[float]:
    """Holm-Bonferroni adjusted p-values (same order as given)."""
    order = np.argsort(pvalues)
    m = len(pvalues)
    adjusted = np.empty(m)
    running = 0.0
    for rank, i in enumerate(order):
        running = max(running, min(1.0, (m - rank) * pvalues[i]))
        adjusted[i] = running
    return adjusted.tolist()


def _numeric(s: pd.Series, name: str) -> pd.Series:
    from app.services.features import to_number

    out = to_number(s)
    if out.notna().sum() < 3:
        raise StatsError(f"'{name}' has fewer than 3 numbers.")
    return out


def _is_numeric(s: pd.Series) -> bool:
    from app.services.features import to_number

    non_null = s.dropna()
    if non_null.empty or s.dtype == bool:
        return False
    return bool(to_number(non_null).notna().mean() >= 0.9 and non_null.nunique() > 2)


def _normal(x: np.ndarray) -> float | None:
    if len(x) < 3:
        return None
    return _f(stats.shapiro(x[:5000]).pvalue)


# ── Number by groups ────────────────────────────────────────────────────


def _two_groups(a: np.ndarray, b: np.ndarray, la: str, lb: str, value: str) -> dict:
    welch = stats.ttest_ind(a, b, equal_var=False)
    ci = welch.confidence_interval(0.95)
    diff = float(np.mean(a) - np.mean(b))
    na, nb = len(a), len(b)
    pooled = math.sqrt(((na - 1) * np.var(a, ddof=1) + (nb - 1) * np.var(b, ddof=1)) / max(na + nb - 2, 1))
    d = diff / pooled if pooled > 0 else None
    g = d * (1 - 3 / (4 * (na + nb) - 9)) if d is not None else None  # Hedges' small-sample correction
    mw = stats.mannwhitneyu(a, b, alternative="two-sided")
    rank_biserial = 1 - 2 * mw.statistic / (na * nb)
    normal_a, normal_b = _normal(a), _normal(b)
    small_and_skewed = any(n < 30 and p is not None and p < 0.05 for n, p in ((na, normal_a), (nb, normal_b)))
    recommended = "mann_whitney" if small_and_skewed else "welch_t"
    p = _f(welch.pvalue) if recommended == "welch_t" else _f(mw.pvalue)
    direction = "higher" if diff > 0 else "lower"
    sentence = (
        f"{_evidence(p).capitalize()} (p = {_fmt(p)}) that {value} differs between {la} and {lb}: "
        f"{la} averages {_fmt(abs(diff))} {direction} (95% CI {_fmt(_f(ci.low))} to {_fmt(_f(ci.high))}); "
        f"effect {_size_word(g, 0.2, 0.5, 0.8)} (Hedges' g = {_fmt(g, 2)})."
    )
    return {
        "kind": "number_by_two_groups",
        "groups": [{"group": la, "n": na, "mean": _f(np.mean(a)), "median": _f(np.median(a)), "std": _f(np.std(a, ddof=1)),
                    "normality_p": normal_a},
                   {"group": lb, "n": nb, "mean": _f(np.mean(b)), "median": _f(np.median(b)), "std": _f(np.std(b, ddof=1)),
                    "normality_p": normal_b}],
        "tests": [
            {"name": "welch_t", "label": "Welch's t-test", "statistic": _f(welch.statistic), "p_value": _f(welch.pvalue),
             "df": _f(welch.df)},
            {"name": "mann_whitney", "label": "Mann-Whitney U", "statistic": _f(mw.statistic), "p_value": _f(mw.pvalue)},
        ],
        "recommended": recommended,
        "why": ("A group is small and not normally distributed, so the rank test is safer."
                if small_and_skewed else "Compares means without assuming equal spread; robust for these sample sizes."),
        "p_value": p,
        "significant": p is not None and p < ALPHA,
        "difference": {"estimate": _f(diff), "ci_low": _f(ci.low), "ci_high": _f(ci.high), "level": 0.95,
                       "label": f"mean of {la} minus mean of {lb}"},
        "effect_size": {"name": "Hedges' g", "value": _f(g), "magnitude": _size_word(g, 0.2, 0.5, 0.8),
                        "rank_biserial": _f(rank_biserial)},
        "sentence": sentence,
    }


def _many_groups(samples: dict[str, np.ndarray], value: str) -> dict:
    arrays = list(samples.values())
    labels = list(samples)
    ag = stats.alexandergovern(*arrays)
    kw = stats.kruskal(*arrays)
    n = sum(len(a) for a in arrays)
    k = len(arrays)
    grand = np.concatenate(arrays).mean()
    ss_between = sum(len(a) * (a.mean() - grand) ** 2 for a in arrays)
    ss_total = float(((np.concatenate(arrays) - grand) ** 2).sum())
    eta2 = ss_between / ss_total if ss_total > 0 else None
    epsilon2 = (kw.statistic - k + 1) / (n - k) if n > k else None
    skewed_small = any(len(a) < 30 and (_normal(a) or 1) < 0.05 for a in arrays)
    recommended = "kruskal" if skewed_small else "welch_anova"
    p = _f(kw.pvalue if skewed_small else ag.pvalue)
    pairs = []
    for (la, a), (lb, b) in combinations(samples.items(), 2):
        test = stats.mannwhitneyu(a, b) if skewed_small else stats.ttest_ind(a, b, equal_var=False)
        pairs.append({"a": la, "b": lb, "difference": _f(a.mean() - b.mean()), "p_value": _f(test.pvalue)})
    for pair, adj in zip(pairs, holm([p_["p_value"] or 1.0 for p_ in pairs])):
        pair["p_adjusted"] = _f(adj)
        pair["significant"] = adj < ALPHA
    means = {la: float(a.mean()) for la, a in samples.items()}
    top, bottom = max(means, key=means.get), min(means, key=means.get)
    return {
        "kind": "number_by_many_groups",
        "groups": [{"group": la, "n": len(a), "mean": _f(a.mean()), "median": _f(np.median(a)),
                    "std": _f(np.std(a, ddof=1))} for la, a in samples.items()],
        "tests": [
            {"name": "welch_anova", "label": "Welch's ANOVA (Alexander-Govern)", "statistic": _f(ag.statistic),
             "p_value": _f(ag.pvalue)},
            {"name": "kruskal", "label": "Kruskal-Wallis", "statistic": _f(kw.statistic), "p_value": _f(kw.pvalue)},
        ],
        "recommended": recommended,
        "why": ("Some groups are small and skewed, so the rank test is safer." if skewed_small
                else "Compares means without assuming equal spread across groups."),
        "p_value": p,
        "significant": p is not None and p < ALPHA,
        "effect_size": {"name": "eta²", "value": _f(eta2), "magnitude": _size_word(eta2, 0.01, 0.06, 0.14),
                        "epsilon_squared": _f(epsilon2)},
        "pairwise": {"method": "Mann-Whitney" if skewed_small else "Welch's t", "correction": "Holm", "pairs": pairs},
        "sentence": (f"{_evidence(p).capitalize()} (p = {_fmt(p)}) that {value} differs across {', '.join(labels[:6])}"
                     f"{'…' if len(labels) > 6 else ''}; highest average {top} ({_fmt(means[top])}), lowest {bottom} "
                     f"({_fmt(means[bottom])}); {sum(p_['significant'] for p_ in pairs)} of {len(pairs)} pairs differ "
                     f"after Holm's correction."),
    }


# ── Category by category ────────────────────────────────────────────────


def _categories(a: pd.Series, b: pd.Series, na: str, nb: str) -> dict:
    table = pd.crosstab(a.astype(str), b.astype(str))
    if table.shape[0] < 2 or table.shape[1] < 2:
        raise StatsError("Both columns need at least two values.")
    if table.shape[0] > MAX_GROUPS or table.shape[1] > MAX_GROUPS:
        raise StatsError(f"Too many values for a table test (at most {MAX_GROUPS} per column).")
    chi = stats.chi2_contingency(table.to_numpy())
    expected = chi.expected_freq
    n = int(table.to_numpy().sum())
    r, c = table.shape
    v = math.sqrt(chi.statistic / (n * (min(r, c) - 1))) if n and min(r, c) > 1 else None
    tests = [{"name": "chi_square", "label": "Chi-square test of independence", "statistic": _f(chi.statistic),
              "p_value": _f(chi.pvalue), "df": int(chi.dof)}]
    recommended, why = "chi_square", "Every expected count is at least 5."
    if (expected < 5).any():
        why = "Some expected counts are under 5, so the chi-square approximation is rough."
        if table.shape == (2, 2):
            fisher = stats.fisher_exact(table.to_numpy())
            tests.append({"name": "fisher_exact", "label": "Fisher's exact test", "statistic": _f(fisher.statistic),
                          "p_value": _f(fisher.pvalue)})
            recommended, why = "fisher_exact", "A 2×2 table with small expected counts: the exact test is used."
    p = next(t["p_value"] for t in tests if t["name"] == recommended)
    resid = (table.to_numpy() - expected) / np.sqrt(np.where(expected > 0, expected, 1))
    cells = sorted(
        ({"row": str(table.index[i]), "column": str(table.columns[j]), "observed": int(table.iat[i, j]),
          "expected": _f(expected[i, j]), "residual": _f(resid[i, j])}
         for i in range(r) for j in range(c)),
        key=lambda x: abs(x["residual"] or 0), reverse=True)[:5]
    return {
        "kind": "category_by_category",
        "table": {"rows": [str(x) for x in table.index], "columns": [str(x) for x in table.columns],
                  "counts": table.to_numpy().astype(int).tolist()},
        "tests": tests, "recommended": recommended, "why": why,
        "p_value": p, "significant": p is not None and p < ALPHA,
        "effect_size": {"name": "Cramér's V", "value": _f(v), "magnitude": _size_word(v, 0.1, 0.3, 0.5)},
        "strongest_cells": cells,
        "sentence": (f"{_evidence(p).capitalize()} (p = {_fmt(p)}) that {na} and {nb} are related; "
                     f"association {_size_word(v, 0.1, 0.3, 0.5)} (Cramér's V = {_fmt(v, 2)}). "
                     + (f"Biggest departure: {cells[0]['row']} × {cells[0]['column']} ({cells[0]['observed']} seen, "
                        f"{_fmt(cells[0]['expected'])} expected)." if cells else "")),
    }


# ── Number by number ────────────────────────────────────────────────────


def _correlation(x: np.ndarray, y: np.ndarray, nx: str, ny: str) -> dict:
    n = len(x)
    if n < 4:
        raise StatsError("Need at least 4 rows with both values.")
    pr = stats.pearsonr(x, y)
    ci = pr.confidence_interval(0.95)
    sp = stats.spearmanr(x, y)
    p = _f(pr.pvalue)
    direction = "rise together" if pr.statistic > 0 else "move in opposite directions"
    return {
        "kind": "number_by_number",
        "n": n,
        "tests": [
            {"name": "pearson", "label": "Pearson correlation", "statistic": _f(pr.statistic), "p_value": _f(pr.pvalue)},
            {"name": "spearman", "label": "Spearman rank correlation", "statistic": _f(sp.statistic),
             "p_value": _f(sp.pvalue)},
        ],
        "recommended": "pearson",
        "why": "Linear association; Spearman (ranks) is shown for curved or outlier-heavy relations.",
        "p_value": p, "significant": p is not None and p < ALPHA,
        "difference": {"estimate": _f(pr.statistic), "ci_low": _f(ci.low), "ci_high": _f(ci.high), "level": 0.95,
                       "label": "Pearson r"},
        "effect_size": {"name": "r", "value": _f(pr.statistic), "magnitude": _size_word(pr.statistic, 0.1, 0.3, 0.5)},
        "sentence": (f"{_evidence(p).capitalize()} (p = {_fmt(p)}) that {nx} and {ny} {direction}: "
                     f"r = {_fmt(_f(pr.statistic), 2)} (95% CI {_fmt(_f(ci.low), 2)} to {_fmt(_f(ci.high), 2)}), "
                     f"Spearman ρ = {_fmt(_f(sp.statistic), 2)}. Correlation alone does not show cause."),
    }


def compare(df: pd.DataFrame, column: str, by: str) -> dict:
    """Pick and run the right test for ``column`` against ``by`` (see the module docstring)."""
    for c in (column, by):
        if c not in df.columns:
            raise StatsError(f"No column named '{c}'.")
    if column == by:
        raise StatsError("Pick two different columns.")
    data = df[[column, by]].dropna()
    if len(data) < 4:
        raise StatsError("Fewer than 4 rows have both values.")
    col_num, by_num = _is_numeric(data[column]), _is_numeric(data[by])
    if col_num and by_num:
        x, y = _numeric(data[column], column), _numeric(data[by], by)
        ok = x.notna() & y.notna()
        result = _correlation(x[ok].to_numpy(), y[ok].to_numpy(), column, by)
    elif col_num or by_num:
        value, group = (column, by) if col_num else (by, column)
        values = _numeric(data[value], value)
        groups = data[group].astype(str)
        counts = groups[values.notna()].value_counts()
        keep = [g for g in counts.index if counts[g] >= 2][:MAX_GROUPS]
        if len(keep) < 2:
            raise StatsError(f"'{group}' needs at least two values with 2+ rows each.")
        samples = {g: values[(groups == g) & values.notna()].to_numpy(dtype=float) for g in keep}
        result = (_two_groups(*samples.values(), *samples.keys(), value) if len(samples) == 2
                  else _many_groups(samples, value))
        result["value_column"], result["group_column"] = value, group
        result["left_out_groups"] = int(len(counts) - len(keep))
    else:
        result = _categories(data[column], data[by], column, by)
    result["columns"] = [column, by]
    result["rows_used"] = int(len(data))
    result["alpha"] = ALPHA
    return result


# ── A/B tests ───────────────────────────────────────────────────────────


def ab_conversion(visitors_a: int, conversions_a: int, visitors_b: int, conversions_b: int) -> dict:
    """Two-proportion z-test, Newcombe 95% CI of B - A, relative lift, and P(B beats A) with uniform priors."""
    from statsmodels.stats.proportion import confint_proportions_2indep, proportions_ztest

    for n, x, name in ((visitors_a, conversions_a, "A"), (visitors_b, conversions_b, "B")):
        if n <= 0 or x < 0 or x > n:
            raise StatsError(f"Variant {name}: conversions must be between 0 and the number of visitors.")
    pa, pb = conversions_a / visitors_a, conversions_b / visitors_b
    z, p = proportions_ztest([conversions_b, conversions_a], [visitors_b, visitors_a])
    low, high = confint_proportions_2indep(conversions_b, visitors_b, conversions_a, visitors_a, method="newcomb")
    rng = np.random.default_rng(SEED)
    draws_a = rng.beta(1 + conversions_a, 1 + visitors_a - conversions_a, 100_000)
    draws_b = rng.beta(1 + conversions_b, 1 + visitors_b - conversions_b, 100_000)
    prob_b = float(np.mean(draws_b > draws_a))
    lift = (pb - pa) / pa if pa > 0 else None
    p = _f(p)
    winner = "B" if pb > pa else "A"
    sentence = (
        f"B converts at {pb:.2%} vs A at {pa:.2%} ({'+' if pb >= pa else ''}{(pb - pa) * 100:.2f} points"
        + (f", {lift:+.1%} relative" if lift is not None else "") + "). "
        + (f"{_evidence(p).capitalize()} of a real difference (p = {_fmt(p)}); {winner} is ahead."
           if p is not None and p < ALPHA else
           f"Not significant (p = {_fmt(p)}): the gap could be chance. Keep the test running or accept no difference.")
        + f" Chance B is truly better: {prob_b:.1%}."
    )
    return {
        "kind": "ab_conversion",
        "variants": [{"variant": "A", "visitors": visitors_a, "conversions": conversions_a, "rate": pa},
                     {"variant": "B", "visitors": visitors_b, "conversions": conversions_b, "rate": pb}],
        "difference": {"estimate": _f(pb - pa), "ci_low": _f(low), "ci_high": _f(high), "level": 0.95,
                       "label": "B rate minus A rate (Newcombe interval)"},
        "relative_lift": _f(lift),
        "tests": [{"name": "two_proportion_z", "label": "Two-proportion z-test", "statistic": _f(z), "p_value": p}],
        "p_value": p, "significant": p is not None and p < ALPHA,
        "probability_b_better": prob_b,
        "sentence": sentence,
    }


def ab_means(values: pd.Series, variant: pd.Series) -> dict:
    """A/B on a number (revenue per user...): Welch's t-test with the CI of B - A, Mann-Whitney alongside."""
    variants = variant.astype(str)
    names = sorted(variants.dropna().unique())
    if len(names) != 2:
        raise StatsError(f"The variant column needs exactly two values; found {len(names)}.")
    numbers = _numeric(values, "metric")
    a = numbers[(variants == names[0]) & numbers.notna()].to_numpy(dtype=float)
    b = numbers[(variants == names[1]) & numbers.notna()].to_numpy(dtype=float)
    if len(a) < 2 or len(b) < 2:
        raise StatsError("Each variant needs at least 2 rows.")
    out = _two_groups(b, a, names[1], names[0], "the metric")
    out["kind"] = "ab_means"
    return out


# ── Sample size ─────────────────────────────────────────────────────────


def sample_size(*, kind: str, alpha: float = ALPHA, power: float = 0.8, baseline_rate: float | None = None,
                minimum_effect: float | None = None, relative: bool = False, std: float | None = None,
                ratio: float = 1.0) -> dict:
    """Rows per group needed to detect ``minimum_effect`` (two-sided).

    ``kind`` "proportion": ``baseline_rate`` and an absolute (or ``relative``) lift.
    ``kind`` "mean": ``std`` of the metric and the smallest difference worth finding.
    """
    from statsmodels.stats.power import NormalIndPower, TTestIndPower
    from statsmodels.stats.proportion import proportion_effectsize

    if not (0 < alpha < 0.5 and 0.5 <= power < 1):
        raise StatsError("alpha must be in (0, 0.5) and power in [0.5, 1).")
    if minimum_effect is None or minimum_effect == 0:
        raise StatsError("Give the smallest effect worth detecting.")
    if kind == "proportion":
        if baseline_rate is None or not 0 < baseline_rate < 1:
            raise StatsError("baseline_rate must be between 0 and 1.")
        target = baseline_rate * (1 + minimum_effect) if relative else baseline_rate + minimum_effect
        if not 0 < target < 1:
            raise StatsError("The target rate falls outside 0..1.")
        effect = proportion_effectsize(target, baseline_rate)
        n = NormalIndPower().solve_power(effect_size=abs(effect), alpha=alpha, power=power, ratio=ratio)
        detail = f"from {baseline_rate:.2%} to {target:.2%}"
    elif kind == "mean":
        if not std or std <= 0:
            raise StatsError("std must be positive.")
        effect = minimum_effect / std
        n = TTestIndPower().solve_power(effect_size=abs(effect), alpha=alpha, power=power, ratio=ratio)
        detail = f"a difference of {minimum_effect:g} (standard deviation {std:g})"
    else:
        raise StatsError("kind must be 'proportion' or 'mean'.")
    per_a = int(math.ceil(n))
    per_b = int(math.ceil(n * ratio))
    return {
        "kind": kind, "alpha": alpha, "power": power, "effect_size": _f(effect),
        "per_group": {"A": per_a, "B": per_b}, "total": per_a + per_b,
        "sentence": (f"To detect {detail} with {power:.0%} power at a {alpha:.0%} false-alarm rate, "
                     f"collect {per_a:,} rows in A and {per_b:,} in B ({per_a + per_b:,} in total)."),
    }


# ── Two models on the same folds ────────────────────────────────────────


def compare_models(scores_a: list[float], scores_b: list[float], *, n_train: int, n_test: int, metric: str,
                   higher_is_better: bool, name_a: str = "A", name_b: str = "B") -> dict:
    """Corrected resampled t-test (Nadeau & Bengio) on paired cross-validation fold scores.

    Fold scores share training rows, so a plain paired t-test overstates certainty;
    the correction inflates the variance by n_test / n_train.
    """
    a, b = np.asarray(scores_a, dtype=float), np.asarray(scores_b, dtype=float)
    if len(a) != len(b) or len(a) < 2:
        raise StatsError("Both models need the same number (2+) of cross-validation folds.")
    d = b - a
    k = len(d)
    var = np.var(d, ddof=1)
    corrected = (1 / k + n_test / max(n_train, 1)) * var
    mean = float(d.mean())
    if corrected <= 0:
        t, p = (math.inf if mean else 0.0), (0.0 if mean else 1.0)
    else:
        t = mean / math.sqrt(corrected)
        p = float(2 * stats.t.sf(abs(t), df=k - 1))
    half = stats.t.ppf(0.975, df=k - 1) * math.sqrt(corrected) if corrected > 0 else 0.0
    b_better = mean > 0 if higher_is_better else mean < 0
    leader = name_b if b_better else name_a
    return {
        "kind": "model_comparison", "metric": metric, "folds": k,
        "mean_a": _f(a.mean()), "mean_b": _f(b.mean()),
        "difference": {"estimate": _f(mean), "ci_low": _f(mean - half), "ci_high": _f(mean + half), "level": 0.95,
                       "label": f"{name_b} minus {name_a} ({metric}, per fold)"},
        "tests": [{"name": "corrected_resampled_t", "label": "Corrected resampled t-test (Nadeau-Bengio)",
                   "statistic": _f(t), "p_value": _f(p)}],
        "p_value": _f(p), "significant": p < ALPHA,
        "sentence": (f"{leader} scores better on {metric} by {abs(mean):.4f} per fold on average; "
                     + (f"{_evidence(p)} (p = {_fmt(p)}) that the gap is real."
                        if p < ALPHA else f"but the gap is within fold-to-fold noise (p = {_fmt(p)}).")),
    }
