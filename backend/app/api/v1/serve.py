from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db as get_db_session
from app.models.api_key import ApiKey
from app.models.model import Model
from app.models.prediction import Prediction
from app.services import inference
from app.services.shap_explainer import ensure_background
from app.services.api_key import consume_rate_limit, validate_api_key

logger = logging.getLogger(__name__)
router = APIRouter()
security = HTTPBearer(auto_error=False)


async def _authorize(
    model_id: uuid.UUID,
    credentials: HTTPAuthorizationCredentials | None,
    db: AsyncSession,
    *,
    permission: str,
    count_request: bool,
) -> tuple[ApiKey, Model]:
    """Check an API key may use this model. Every failure that could reveal
    whether a model exists in another workspace returns the same 404."""
    if not credentials:
        raise HTTPException(
            status_code=401,
            detail="API key required. Pass as Authorization: Bearer gfk_...",
        )
    api_key = await validate_api_key(credentials.credentials)
    if not api_key:
        raise HTTPException(status_code=401, detail="Invalid or expired API key")
    if permission not in (api_key.permissions or []):
        raise HTTPException(status_code=403, detail=f"API key lacks the '{permission}' permission")

    model = await db.get(Model, model_id)
    if not model or model.workspace_id != api_key.workspace_id:
        raise HTTPException(status_code=404, detail="Model not found")
    if api_key.model_id and api_key.model_id != model_id:
        raise HTTPException(status_code=403, detail="API key not authorized for this model")

    if count_request:
        allowed, reset_in = await consume_rate_limit(api_key)
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail=f"Rate limit of {api_key.rate_limit} requests per hour exceeded",
                headers={"Retry-After": str(reset_in)},
            )
    return api_key, model


class PredictionRequest(BaseModel):
    features: dict[str, float | int | str | bool | None]
    return_shap: bool = False


class PredictionResponse(BaseModel):
    prediction: float | str | None
    probabilities: dict[str, float] | None = None
    # Regression: 90% conformal prediction range {"lower", "upper", "level"}.
    interval: dict | None = None
    shap_values: dict[str, float] | None = None
    model_id: str
    model_name: str
    model_version: int


@router.post(
    "/models/{model_id}/serve",
    response_model=PredictionResponse,
    summary="Serve model prediction",
    description="Send inference request to a deployed model. Requires API key in Authorization header.",
)
async def serve_prediction(
    model_id: uuid.UUID,
    body: PredictionRequest,
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: AsyncSession = Depends(get_db_session),
):
    _, model = await _authorize(model_id, credentials, db, permission="predict", count_request=True)
    if not model.is_deployed:
        raise HTTPException(status_code=400, detail="Model is not deployed")
    if not model.model_s3_key:
        raise HTTPException(status_code=400, detail="Model artifacts not available")

    try:
        lm = await inference.load_model(model)
        if body.return_shap:
            lm = await ensure_background(model, lm)
    except inference.ModelArtifactError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        raise HTTPException(status_code=400, detail="Model artifacts could not be loaded. Retrain the model.")

    try:
        result, shap_values = await run_in_threadpool(_serve_one, lm, body.features, body.return_shap)
    except inference.InputError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # Logged like realtime predictions, so monitoring (drift, traffic) sees served traffic too.
    try:
        output_data: dict = {"prediction": result.values[0], "source": "serve"}
        if result.intervals and result.intervals[0]:
            output_data["interval"] = result.intervals[0]
        probabilities = result.probability_dict(0)
        if probabilities:
            output_data["probabilities"] = probabilities
        db.add(Prediction(
            model_id=model.id, workspace_id=model.workspace_id, creator_id=model.creator_id,
            input_data={str(k): inference.to_jsonable(v) for k, v in body.features.items()},
            output_data=output_data, confidence=result.confidence[0],
        ))
        await db.commit()
    except Exception:
        await db.rollback()
        logger.warning("Could not log a served prediction", exc_info=True)

    return PredictionResponse(
        prediction=result.values[0],
        probabilities=result.probability_dict(0),
        interval=result.intervals[0] if result.intervals else None,
        shap_values=shap_values,
        model_id=str(model.id),
        model_name=model.name,
        model_version=model.version,
    )


def _serve_one(lm: inference.LoadedModel, features: dict, return_shap: bool):
    X = inference.prepare_input(lm, features, require_all=True)
    result = inference.predict(lm, X)
    shap_values = None
    if return_shap:
        try:
            shap_values = inference.explain(lm, X, per_row_predicted_class=True).row(0)
        except Exception:
            logger.warning("SHAP explanation failed for served model", exc_info=True)
    return result, shap_values


@router.get("/models/{model_id}/serve/health")
async def serve_health(
    model_id: uuid.UUID,
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: AsyncSession = Depends(get_db_session),
):
    # Same key checks as predictions (feature names and target are not
    # public), but health checks don't count against the rate limit.
    _, model = await _authorize(model_id, credentials, db, permission="predict", count_request=False)

    return {
        "model_id": str(model.id),
        "model_name": model.name,
        "model_version": model.version,
        "status": model.status.value,
        "is_deployed": model.is_deployed,
        "algorithm": model.algorithm,
        "task": model.task.value,
        "features": model.feature_columns,
        "target": model.target_column,
    }
