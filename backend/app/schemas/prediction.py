from __future__ import annotations

import uuid

from pydantic import BaseModel, Field

from app.models.dataset import JobStatus
from app.schemas.common import TimestampMixin, UUIDMixin


class BatchPredictionRequest(BaseModel):
    model_id: uuid.UUID
    name: str | None = None
    file_content: str | None = None
    s3_key: str | None = None


class RealtimePredictionRequest(BaseModel):
    model_id: uuid.UUID
    features: dict


class PredictionResponse(BaseModel):
    id: uuid.UUID
    input_data: dict
    output_data: dict
    confidence: float | None = None
    shap_explanation: dict | None = None
    created_at: str


class PredictionBatchResponse(UUIDMixin, TimestampMixin):
    workspace_id: uuid.UUID
    model_id: uuid.UUID
    creator_id: uuid.UUID
    name: str | None = None
    row_count: int | None = None
    status: JobStatus
    error_message: str | None = None


class PredictionBatchDetailResponse(PredictionBatchResponse):
    output_s3_key: str | None = None
    predictions: list[PredictionResponse] | None = None
