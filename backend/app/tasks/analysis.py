from __future__ import annotations

import uuid
from io import BytesIO

import pandas as pd

from app.db.session import create_async_session
from app.models.dataset import Dataset, JobStatus
from app.models.user import User
from app.services.cleaning import DataCleaner
from app.services.charts import ChartGenerator
from app.services.llm import LLMService
from app.services.notification_service import send_notification
from app.services.profiling import DataProfiler, _hashable, clean_json
from app.services.storage import StorageService
from app.tasks.celery_app import celery_app


@celery_app.task(bind=True, name="analyze_dataset", max_retries=3, default_retry_delay=60)
def analyze_dataset(self, dataset_id: str, user_id: str | None = None):
    import asyncio
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        loop.run_until_complete(_run_analysis(dataset_id, user_id))
    finally:
        loop.close()


async def _run_analysis(dataset_id: str, user_id: str | None = None):
    local_session = create_async_session()
    async with local_session() as db:
        dataset = await db.get(Dataset, uuid.UUID(dataset_id))
        if not dataset:
            raise ValueError(f"Dataset {dataset_id} not found")

        dataset.status = JobStatus.RUNNING
        await db.commit()

        try:
            storage = StorageService()
            file_bytes = await storage.download(dataset.s3_key)
            df = _load_dataframe(file_bytes, dataset.file_format)
            df.columns = [str(c) for c in df.columns]
            for col in df.columns:  # lists/dicts (JSON files) can't be counted or compared
                df[col] = _hashable(df[col])

            profiler = DataProfiler()
            profile = profiler.profile(df)

            dataset.row_count = profile["row_count"]
            dataset.column_count = profile["column_count"]
            dataset.columns_meta = profile["columns"]
            dataset.profile = profile

            cleaner = DataCleaner()
            clean_report = clean_json(cleaner.analyze(df))
            dataset.cleaning_report = clean_report

            llm_kwargs: dict = {}
            if user_id:
                user = await db.get(User, uuid.UUID(user_id))
                if user:
                    # Try default config from llm_configs list first
                    configs = user.llm_configs if isinstance(user.llm_configs, list) else []
                    default_cfg = next((c for c in configs if c.get("is_default")), None)
                    if default_cfg:
                        llm_kwargs["api_key"] = default_cfg["api_key"]
                        llm_kwargs["base_url"] = default_cfg["base_url"]
                        llm_kwargs["model"] = default_cfg["model"]
                    elif user.llm_api_key:
                        # Fallback to legacy single fields
                        llm_kwargs["api_key"] = user.llm_api_key
                        if user.llm_base_url:
                            llm_kwargs["base_url"] = user.llm_base_url
                        if user.llm_model:
                            llm_kwargs["model"] = user.llm_model
            llm = LLMService(**llm_kwargs)
            preview_csv = df.head(20).to_csv()
            ai_summary = await llm.generate_dataset_summary(preview_csv, profile, clean_report)

            chart_gen = ChartGenerator()
            charts = chart_gen.generate_charts(df, profile)
            profile["charts"] = charts
            dataset.profile = profile
            if ai_summary:
                ai_summary["visualizations"] = charts
            dataset.ai_summary = clean_json(ai_summary) if ai_summary else ai_summary

            dataset.status = JobStatus.COMPLETED

            try:
                from app.models.notification import NotificationType
                await send_notification(
                    db,
                    workspace_id=dataset.workspace_id,
                    user_id=dataset.uploader_id,
                    type=NotificationType.DATASET_PROCESSED,
                    title=f"Dataset Ready: {dataset.name}",
                    body=f"{dataset.row_count} rows, {dataset.column_count} columns analyzed.",
                    data={"dataset_id": str(dataset.id), "row_count": dataset.row_count, "column_count": dataset.column_count},
                )
            except Exception:
                pass

            await db.commit()

        except Exception as e:
            dataset.status = JobStatus.FAILED
            dataset.profile = {"error": str(e)}
            try:
                from app.models.notification import NotificationType
                await send_notification(
                    db,
                    workspace_id=dataset.workspace_id,
                    user_id=dataset.uploader_id,
                    type=NotificationType.DATASET_PROCESSED,
                    title=f"Dataset Analysis Failed: {dataset.name}",
                    body=str(e)[:500],
                    data={"dataset_id": str(dataset.id), "error": str(e)[:500]},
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
    raise ValueError(f"Unsupported format: {fmt}")
