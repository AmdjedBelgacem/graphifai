from __future__ import annotations

import math
import uuid
from io import BytesIO

import pandas as pd

from app.db.session import create_async_session
from app.models.dataset import JobStatus
from app.models.prediction import Prediction, PredictionBatch
from app.services import inference
from app.services.notification_service import send_notification
from app.services.storage import StorageService
from app.tasks.celery_app import celery_app


@celery_app.task(bind=True, name="run_batch_prediction", max_retries=2, default_retry_delay=60)
def run_batch_prediction(self, batch_id: str):
    import asyncio
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        loop.run_until_complete(_run_batch_prediction(batch_id))
    finally:
        loop.close()


async def _run_batch_prediction(batch_id: str):
    local_session = create_async_session()
    async with local_session() as db:
        batch = await db.get(PredictionBatch, uuid.UUID(batch_id))
        if not batch:
            raise ValueError(f"Prediction batch {batch_id} not found")

        batch.status = JobStatus.RUNNING
        await db.commit()

        try:
            storage = StorageService()
            from app.models.model import Model

            model_record = await db.get(Model, batch.model_id)
            if model_record is None:
                raise ValueError("The model for this batch no longer exists")
            lm = await inference.load_model(model_record)

            input_bytes = await storage.download(batch.input_s3_key)
            df = _load_dataframe(input_bytes, batch.input_file_format or "csv")
            if df.empty:
                raise inference.InputError("The uploaded file has no rows")

            X = inference.prepare_input(lm, df, require_all=True)
            result = inference.predict(lm, X)

            pred_records = []
            for i in range(len(df)):
                output_data: dict = {"prediction": result.values[i]}
                if result.intervals and result.intervals[i]:
                    output_data["interval"] = result.intervals[i]
                if lm.is_classification:
                    output_data["label"] = result.values[i]
                    probabilities = result.probability_dict(i)
                    if probabilities:
                        output_data["probabilities"] = probabilities
                pred_records.append(Prediction(
                    batch_id=batch.id,
                    model_id=batch.model_id,
                    workspace_id=batch.workspace_id,
                    creator_id=batch.creator_id,
                    row_index=i,
                    input_data={str(k): inference.to_jsonable(v) for k, v in df.iloc[i].to_dict().items()},
                    output_data=output_data,
                    confidence=_safe_float(result.confidence[i]),
                ))

            db.add_all(pred_records)

            output_df = df.copy()
            output_df["prediction"] = result.values
            if any(result.intervals):
                output_df["prediction_lower_90"] = [iv["lower"] if iv else None for iv in result.intervals]
                output_df["prediction_upper_90"] = [iv["upper"] if iv else None for iv in result.intervals]
            if result.probabilities is not None and result.class_labels:
                for j, label in enumerate(result.class_labels):
                    output_df[f"probability_{label}"] = result.probabilities[:, j]

            output_buffer = BytesIO()
            output_df.to_csv(output_buffer, index=False)
            output_s3_key = f"predictions/{batch.workspace_id}/{batch.id}/output.csv"
            await storage.upload(output_s3_key, output_buffer.getvalue())

            batch.output_s3_key = output_s3_key
            batch.row_count = len(df)
            batch.status = JobStatus.COMPLETED

            try:
                from app.models.notification import NotificationType
                await send_notification(
                    db,
                    workspace_id=batch.workspace_id,
                    user_id=batch.creator_id,
                    type=NotificationType.PREDICTION_READY,
                    title=f"Predictions Ready: {batch.name or 'Batch'}",
                    body=f"Batch prediction completed with {len(df)} rows.",
                    data={"batch_id": str(batch.id), "row_count": len(df)},
                )
            except Exception:
                pass

            await db.commit()

        except Exception as e:
            await db.rollback()
            batch = await db.get(PredictionBatch, uuid.UUID(batch_id))
            batch.status = JobStatus.FAILED
            batch.error_message = str(e)
            try:
                from app.models.notification import NotificationType
                await send_notification(
                    db,
                    workspace_id=batch.workspace_id,
                    user_id=batch.creator_id,
                    type=NotificationType.PREDICTION_READY,
                    title=f"Prediction Failed: {batch.name or 'Batch'}",
                    body=str(e)[:500],
                    data={"batch_id": str(batch.id), "error": str(e)[:500]},
                )
            except Exception:
                pass
            await db.commit()
            raise


def _load_dataframe(data: bytes, fmt: str) -> pd.DataFrame:
    if fmt == "csv":
        return pd.read_csv(BytesIO(data))
    elif fmt == "parquet":
        return pd.read_parquet(BytesIO(data))
    elif fmt in ("xlsx", "xls"):
        return pd.read_excel(BytesIO(data))
    elif fmt == "json":
        return pd.read_json(BytesIO(data))
    return pd.read_csv(BytesIO(data))


def _safe_float(value) -> float | None:
    if value is None:
        return None
    value = float(value)
    return None if math.isnan(value) or math.isinf(value) else value
