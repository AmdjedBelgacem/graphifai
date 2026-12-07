from __future__ import annotations

import uuid
from enum import Enum as PyEnum

from sqlalchemy import Boolean, Enum, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin
from app.models.dataset import JobStatus


class ModelTask(str, PyEnum):
    REGRESSION = "regression"
    CLASSIFICATION = "classification"


class Model(TimestampMixin, Base):
    __tablename__ = "models"
    __table_args__ = (
        Index("ix_model_version", "workspace_id", "name", "version"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    creator_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    training_dataset_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("datasets.id"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    description: Mapped[str | None] = mapped_column(String(2000))
    task: Mapped[ModelTask] = mapped_column(
        Enum(ModelTask, values_callable=lambda x: [e.value for e in x]), nullable=False,
    )
    target_column: Mapped[str] = mapped_column(String(256), nullable=False)
    feature_columns: Mapped[list] = mapped_column(JSONB, default=list)
    algorithm: Mapped[str] = mapped_column(String(128), nullable=False)
    framework: Mapped[str] = mapped_column(String(64), nullable=False)
    hyperparameters: Mapped[dict] = mapped_column(JSONB, default=dict)
    metrics: Mapped[dict] = mapped_column(JSONB, default=dict)
    # Held-out evaluation in detail: curves, confusion matrix, baseline,
    # cross-validation, conformal prediction ranges (see services/evaluation.py).
    evaluation: Mapped[dict | None] = mapped_column(JSONB)
    feature_importance: Mapped[dict | None] = mapped_column(JSONB)
    shap_values: Mapped[dict | None] = mapped_column(JSONB)
    model_s3_key: Mapped[str | None] = mapped_column(String(1024))
    mlflow_run_id: Mapped[str | None] = mapped_column(String(64))
    mlflow_tracking_uri: Mapped[str | None] = mapped_column(String(512))
    class_names: Mapped[list | None] = mapped_column(JSONB)
    artifact_uris: Mapped[dict] = mapped_column(JSONB, default=dict)
    is_deployed: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[JobStatus] = mapped_column(
        Enum(JobStatus, values_callable=lambda x: [e.value for e in x]),
        default=JobStatus.PENDING, nullable=False,
    )
    parent_model_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("models.id"))

    # Time series
    date_column: Mapped[str | None] = mapped_column(String(256))
    forecast_horizon: Mapped[int | None] = mapped_column(Integer, default=30)

    # AutoML / ensemble tracking
    best_model_name: Mapped[str | None] = mapped_column(String(128))
    ensemble_models: Mapped[list | None] = mapped_column(JSONB)
    automl_details: Mapped[dict | None] = mapped_column(JSONB)

    workspace = relationship("Workspace", back_populates="models")
    creator = relationship("User", back_populates="models")
    training_dataset = relationship("Dataset", back_populates="models")
    predictions = relationship("Prediction", back_populates="model")
    prediction_batches = relationship("PredictionBatch", back_populates="model")
    parent_model = relationship("Model", remote_side="Model.id", backref="child_models")
