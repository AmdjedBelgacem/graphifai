#!/usr/bin/env python3
"""Seed the database with demo data for development and testing.

Usage:
  docker compose run --rm backend python scripts/seed.py
  python scripts/seed.py  (if DB is running locally)
"""

import asyncio
import csv
import io
import uuid
from pathlib import Path

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import async_session_factory
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceType
from app.models.membership import Membership, Role
from app.models.dataset import Dataset, JobStatus
from app.models.model import Model, ModelTask
from app.models.prediction import PredictionBatch, Prediction


IRIS_CSV_PATH = Path(__file__).parent / "sample_data" / "iris.csv"


async def seed():
    async with async_session_factory() as db:
        existing = await db.scalar(select(User).where(User.email == "demo@graphifai.com"))
        if existing:
            print("Database already seeded. Skipping.")
            return

        # ── Demo user ──
        user = User(
            id=uuid.uuid4(),
            email="demo@graphifai.com",
            username="demo",
            hashed_password=hash_password("demo1234"),
            display_name="Demo User",
            is_verified=True,
        )
        db.add(user)
        await db.flush()

        # ── Public workspace ──
        workspace = Workspace(
            id=uuid.uuid4(),
            name="Demo Workspace",
            slug="demo",
            description="Pre-loaded demo workspace with the Iris dataset and a trained Random Forest model.",
            workspace_type=WorkspaceType.PUBLIC,
            owner_id=user.id,
        )
        db.add(workspace)
        await db.flush()

        membership = Membership(
            id=uuid.uuid4(),
            user_id=user.id,
            workspace_id=workspace.id,
            role=Role.OWNER,
        )
        db.add(membership)
        await db.flush()

        # ── Iris dataset ──
        dataset_id = uuid.uuid4()
        csv_content = IRIS_CSV_PATH.read_text()
        row_count = sum(1 for _ in csv.reader(io.StringIO(csv_content))) - 1  # exclude header

        dataset = Dataset(
            id=dataset_id,
            workspace_id=workspace.id,
            uploader_id=user.id,
            name="Iris Dataset",
            original_filename="iris.csv",
            file_format="csv",
            s3_key=f"datasets/{workspace.id}/{dataset_id}/iris.csv",
            file_size_bytes=len(csv_content.encode()),
            hash_sha256="abc123",
            row_count=row_count,
            column_count=5,
            status=JobStatus.COMPLETED,
        )
        db.add(dataset)
        await db.flush()

        # ── Trained model ──
        model_id = uuid.uuid4()
        model = Model(
            id=model_id,
            workspace_id=workspace.id,
            creator_id=user.id,
            training_dataset_id=dataset_id,
            name="Iris Random Forest",
            algorithm="random_forest",
            framework="scikit-learn",
            task=ModelTask.CLASSIFICATION,
            target_column="species",
            status=JobStatus.COMPLETED,
            metrics={"accuracy": 0.9667, "f1_macro": 0.9665, "precision_macro": 0.9694, "recall_macro": 0.9667},
            feature_importance={
                "petal_length": 0.44,
                "petal_width": 0.42,
                "sepal_length": 0.10,
                "sepal_width": 0.04,
            },
            hyperparameters={
                "n_estimators": 100,
                "max_depth": None,
                "test_split": 0.2,
                "random_state": 42,
            },
        )
        db.add(model)
        await db.flush()

        # ── Sample prediction batch ──
        batch_id = uuid.uuid4()
        batch = PredictionBatch(
            id=batch_id,
            workspace_id=workspace.id,
            model_id=model_id,
            creator_id=user.id,
            name="Sample batch (iris.csv)",
            input_s3_key=f"predictions/{workspace.id}/{batch_id}/input.csv",
            status=JobStatus.COMPLETED,
            row_count=row_count,
        )
        db.add(batch)

        await db.commit()

        print("=" * 60)
        print("  Database seeded successfully!")
        print("=" * 60)
        print()
        print("  Login credentials:")
        print("    Email:    demo@graphifai.com")
        print("    Password: demo1234")
        print()
        print("  Pre-loaded data:")
        print(f"    Workspace:  Demo Workspace (slug: demo)")
        print(f"    Dataset:    Iris Dataset ({row_count} rows)")
        print(f"    Model:      Iris Random Forest (accuracy: 96.7%)")
        print(f"    Batch:      Sample batch ({row_count} predictions)")
        print()
        print("  Navigate to:  http://localhost:3000/w/demo")
        print("=" * 60)


if __name__ == "__main__":
    asyncio.run(seed())
