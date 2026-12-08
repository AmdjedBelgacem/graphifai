"""The tutorial's sample files: a made-up subscription business, so the tour runs on real uploads.

Seeded (42), so every workspace gets the same files and the same results. Nothing here is real customer data.

* ``churn``: 2,400 subscribers with ``churned`` (yes / no) to predict; 5% of ``monthly_charges`` are missing
  and ``customer_id`` is an identifier, so the analysis and the training show how both are handled.
* ``new_rows``: 300 other subscribers without ``churned``: the file a batch prediction scores.
* ``competition``: the same business as a Kaggle-style contest: train / test / sample_submission + a brief.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

NAMES = {
    "churn": "Tutorial · Customer churn",
    "new_rows": "Tutorial · New customers",
    "competition_train": "Tutorial · Churn contest (train)",
    "competition_test": "Tutorial · Churn contest (test)",
    "competition_sample": "Tutorial · Churn contest (sample submission)",
}

DESCRIPTIONS = {
    "churn": "Sample data from the tutorial: 2,400 made-up subscribers. Predict 'churned' (yes / no).",
    "new_rows": "Sample data from the tutorial: 300 made-up subscribers to score with a churn model.",
    "competition_train": "Sample data from the tutorial: the contest's training file (has 'churned').",
    "competition_test": "Sample data from the tutorial: the contest's test file (no 'churned').",
    "competition_sample": "Sample data from the tutorial: the submission format the contest expects.",
}

COMPETITION_BRIEF = (
    "Churn contest (tutorial sample)\n\n"
    "Predict whether each subscriber in test.csv leaves within the next quarter.\n\n"
    "Evaluation: submissions are evaluated on area under the ROC curve between the predicted probability "
    "and the observed target.\n\n"
    "Submission file: for each customer_id in the test set, predict a probability for churned. "
    "The file should contain a header and have the format: customer_id,churned"
)


def subscribers(n: int, seed: int, start: int = 100000) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    tenure = rng.integers(1, 72, n)
    charges = np.round(rng.normal(70, 25, n).clip(18, 140), 2)
    contract = rng.choice(["Month-to-month", "One year", "Two year"], n, p=[0.55, 0.25, 0.2])
    support = rng.integers(0, 8, n)
    plan = rng.choice(["Basic", "Plus", "Pro"], n)
    region = rng.choice(["North", "South", "East", "West"], n)
    logit = (-1.2 - 0.04 * tenure + 0.02 * (charges - 70) + np.where(contract == "Month-to-month", 1.4, -0.6)
             + 0.25 * support)
    churn = rng.random(n) < 1 / (1 + np.exp(-logit))
    df = pd.DataFrame({
        "customer_id": [f"C{start + i}" for i in range(n)], "tenure_months": tenure, "monthly_charges": charges,
        "contract": contract, "support_calls": support, "plan": plan, "region": region,
        "churned": np.where(churn, "yes", "no"),
    })
    df.loc[rng.choice(n, n // 20, replace=False), "monthly_charges"] = np.nan
    return df


def files(kind: str) -> dict[str, bytes]:
    """{name key: CSV bytes} for one kind: churn, new_rows or competition."""
    if kind == "churn":
        return {"churn": subscribers(2400, 42).to_csv(index=False).encode()}
    if kind == "new_rows":
        return {"new_rows": subscribers(300, 7, start=200000).drop(columns="churned").to_csv(index=False).encode()}
    if kind == "competition":
        everyone = subscribers(3000, 11, start=300000)
        train, test = everyone.iloc[:2000], everyone.iloc[2000:].drop(columns="churned")
        sample = pd.DataFrame({"customer_id": test["customer_id"], "churned": 0.5})
        return {"competition_train": train.to_csv(index=False).encode(),
                "competition_test": test.to_csv(index=False).encode(),
                "competition_sample": sample.to_csv(index=False).encode()}
    raise ValueError(f"Unknown sample: {kind}")
