from __future__ import annotations

import uuid

from pydantic import BaseModel, Field

from app.models.dataset import JobStatus
from app.models.model import ModelTask
from app.schemas.common import TimestampMixin, UUIDMixin
from app.schemas.user import UserResponse


class TrainConfig(BaseModel):
    name: str = Field(..., min_length=1, max_length=256)
    training_dataset_id: uuid.UUID
    target_column: str
    feature_columns: list[str] | None = None
    task: str = "auto"
    algorithm: str = "auto"
    framework: str = "auto"
    hyperparameters: dict = Field(default_factory=dict)
    use_automl: bool = True
    time_budget: int = Field(default=300, ge=60, le=86400)
    test_split: float = Field(default=0.2, ge=0.05, le=0.5)
    cross_validation_folds: int = Field(default=5, ge=2, le=20)
    # Hyperparameter search for a manually chosen algorithm (AutoML searches on its own).
    tune: bool = False
    tuning_trials: int = Field(default=30, ge=5, le=200)
    parent_model_id: uuid.UUID | None = None
    # Binary models: a fixed yes/no cut-off (default: chosen on out-of-fold predictions).
    threshold: float | None = Field(default=None, gt=0.0, lt=1.0)
    # Scores per value of this column on the test rows (fairness). It may be a column left out of the features.
    group_column: str | None = None
    # Free text: 0 = TF-IDF word weights; n > 0 = n LSA topics per text column.
    text_topics: int = Field(default=0, ge=0, le=100)
    # Pretrained networks: images through ResNet-18 (a convolutional network), text through DistilBERT
    # (a transformer); encoder_epochs > 0 fine-tunes the network's last block on the target first.
    image_encoder: str = Field(default="handmade", pattern="^(handmade|resnet18)$")
    text_encoder: str = Field(default="tfidf", pattern="^(tfidf|distilbert)$")
    encoder_epochs: int = Field(default=0, ge=0, le=10)

    # Time series
    date_column: str | None = None
    forecast_horizon: int = Field(default=30, ge=1, le=365)
    # Many series in one file (store, product ...): one global model, each series its own history.
    series_column: str | None = None
    # Numeric columns whose value on the forecast date is known in advance (planned price, promotion, holiday).
    known_columns: list[str] = Field(default_factory=list, max_length=20)


class ModelResponse(UUIDMixin, TimestampMixin):
    workspace_id: uuid.UUID
    creator_id: uuid.UUID
    training_dataset_id: uuid.UUID
    name: str
    version: int
    description: str | None = None
    task: ModelTask
    target_column: str
    feature_columns: list
    algorithm: str
    framework: str
    hyperparameters: dict
    metrics: dict
    evaluation: dict | None = None
    feature_importance: dict | None = None
    is_deployed: bool
    status: JobStatus
    creator: UserResponse | None = None
    best_model_name: str | None = None
    ensemble_models: list | None = None
    automl_details: dict | None = None
    date_column: str | None = None
    forecast_horizon: int | None = None


class ModelDetailResponse(ModelResponse):
    mlflow_run_id: str | None = None
    shap_values: dict | None = None
    model_s3_key: str | None = None
    artifact_uris: dict = {}


class ModelComparisonRequest(BaseModel):
    model_ids: list[uuid.UUID] = Field(..., min_length=2, max_length=10)
    metrics: list[str] = Field(default_factory=list)


class DeployConfig(BaseModel):
    enable_api: bool = True
    api_key_required: bool = True
    max_batch_size: int = Field(default=1000, ge=1, le=100000)
    enable_monitoring: bool = True
