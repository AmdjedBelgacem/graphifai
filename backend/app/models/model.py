import uuid
from sqlalchemy import String, Integer, Boolean, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base, TimestampMixin, UUIDMixin
from app.models.enums import ModelTask, JobStatus


class Model(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "models"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    training_dataset_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("datasets.id"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    task: Mapped[ModelTask] = mapped_column(Enum(ModelTask))
    target_column: Mapped[str] = mapped_column(String(256), nullable=False)
    feature_columns: Mapped[list] = mapped_column(JSONB, default=list)
    algorithm: Mapped[str] = mapped_column(String(128))
    framework: Mapped[str] = mapped_column(String(64))
    hyperparameters: Mapped[dict] = mapped_column(JSONB, default=dict)
    metrics: Mapped[dict] = mapped_column(JSONB, default=dict)
    feature_importance: Mapped[dict | None] = mapped_column(JSONB)
    shap_values_path: Mapped[str | None] = mapped_column(String(1024))
    model_s3_key: Mapped[str] = mapped_column(String(1024))
    mlflow_run_id: Mapped[str | None] = mapped_column(String(64))
    artifact_uris: Mapped[dict] = mapped_column(JSONB, default=dict)
    is_deployed: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[JobStatus] = mapped_column(Enum(JobStatus), default=JobStatus.PENDING)
    parent_model_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("models.id"))

    workspace = relationship("Workspace", back_populates="models")
    creator = relationship("User", back_populates="models")
    training_dataset = relationship("Dataset", back_populates="models")
    predictions = relationship("Prediction", back_populates="model")
    parent_model = relationship("Model", remote_side="Model.id", backref="child_models")
