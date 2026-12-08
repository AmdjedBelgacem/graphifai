from __future__ import annotations

import logging
import uuid
from io import BytesIO

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.services import uploads
from app.services.jobs import enqueue
from app.api.deps import get_current_user, pagination_params, RBACRequire, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.dataset import Dataset, JobStatus
from app.models.membership import Membership
from app.models.model import Model
from app.models.prediction import Prediction, PredictionBatch
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.dataset import DatasetDetailResponse, DatasetResponse, DatasetUpdate, DatasetUploadResponse, ChatRequest, ChatResponse, ChatMessage
from app.services.storage import StorageService
from app.tasks.analysis import analyze_dataset
from app.api.v1.graphai import _resolve_llm_kwargs

logger = logging.getLogger(__name__)

router = APIRouter()


class UploadUrlBody(BaseModel):
    filename: str = Field(..., min_length=1, max_length=255)


@router.post("/upload-url", summary="Signed URL to send a file straight to storage (hosted deployment)")
async def upload_url(
    body: UploadUrlBody,
    workspace: Workspace = Depends(resolve_workspace),
    membership: Membership = Depends(RBACRequire("upload_data")),
) -> dict:
    return await uploads.signed_url(workspace.id, body.filename)


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_dataset(
    workspace: Workspace = Depends(resolve_workspace),
    file: UploadFile | None = File(None),
    upload_key: str | None = Form(None, description="Instead of file: the key from /upload-url"),
    upload_filename: str | None = Form(None),
    name: str = Form(...),
    description: str = Form(""),
    is_training: bool = Form(True),
    description_file: UploadFile | None = File(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("upload_data")),
) -> DatasetUploadResponse:
    if upload_key:
        content = await uploads.read(workspace.id, upload_key)
        filename = upload_filename or uploads.filename_of(upload_key)
        content_type = None
    elif file is not None:
        content = await file.read()
        filename, content_type = file.filename, file.content_type
    else:
        raise HTTPException(status_code=422, detail="Send a file.")
    if len(content) > 500 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File exceeds 500MB limit")

    ext = filename.rsplit(".", 1)[-1].lower() if filename else "csv"
    if ext not in ("csv", "parquet", "xlsx", "xls", "json", "zip"):
        raise HTTPException(status_code=400, detail=f"Unsupported file format: .{ext}")
    upload_name = filename or "upload.csv"
    if ext == "zip":
        # A zip of class folders of images: stored as a table (image thumbnail, label, file).
        from fastapi.concurrency import run_in_threadpool

        from app.services.images import ImageError, zip_to_frame

        try:
            frame = await run_in_threadpool(zip_to_frame, content)
        except ImageError as e:
            raise HTTPException(status_code=422, detail=str(e))
        content = frame.to_csv(index=False).encode()
        ext = "csv"
        upload_name = upload_name.rsplit(".", 1)[0] + ".csv"
        if not description:
            description = (f"{len(frame)} images in {frame['label'].nunique()} classes from {filename}"
                           + (f" ({frame.attrs['skipped']} unreadable files skipped)" if frame.attrs.get("skipped") else "")
                           + ". Predict 'label' from 'image'.")

    storage = StorageService()
    if upload_key and ext != "zip" and upload_name == filename:
        s3_key = upload_key  # already in storage, as is
    else:
        s3_key = storage.generate_key(workspace.id, "datasets", upload_name)
        await storage.upload(s3_key, content, content_type=content_type)
        if upload_key:
            await storage.delete(upload_key)

    file_hash = StorageService.compute_hash(content)

    desc_s3_key = None
    if description_file:
        desc_content = await description_file.read()
        desc_s3_key = storage.generate_key(workspace.id, "descriptions", description_file.filename or "description.md")
        await storage.upload(desc_s3_key, desc_content)

    dataset = Dataset(
        workspace_id=workspace.id,
        uploader_id=user.id,
        name=name,
        description=description or None,
        original_filename=filename or "unknown",
        file_format=ext,
        file_size_bytes=len(content),
        s3_key=s3_key,
        description_file_key=desc_s3_key,
        hash_sha256=file_hash,
        is_training=is_training,
        status=JobStatus.PENDING,
    )
    db.add(dataset)
    await db.commit()
    await db.refresh(dataset)

    await enqueue(analyze_dataset, str(dataset.id), user_id=str(user.id))

    return DatasetUploadResponse(
        id=dataset.id,
        name=dataset.name,
        status=dataset.status,
        message="Upload successful. Analysis pipeline starting.",
    )


@router.get("")
async def list_datasets(
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
    pagination: dict = Depends(pagination_params),
    is_training: bool | None = None,
) -> dict:
    query = select(Dataset).where(Dataset.workspace_id == workspace.id)
    count_query = select(func.count()).select_from(Dataset).where(Dataset.workspace_id == workspace.id)

    if is_training is not None:
        query = query.where(Dataset.is_training == is_training)
        count_query = count_query.where(Dataset.is_training == is_training)

    total = await db.scalar(count_query) or 0
    result = await db.execute(
        query.order_by(Dataset.created_at.desc())
        .offset(pagination["offset"])
        .limit(pagination["limit"])
    )
    datasets = result.scalars().all()

    return {
        "data": [
            DatasetResponse(
                id=d.id,
                workspace_id=d.workspace_id,
                uploader_id=d.uploader_id,
                name=d.name,
                original_filename=d.original_filename,
                file_format=d.file_format,
                file_size_bytes=d.file_size_bytes,
                description=d.description,
                row_count=d.row_count,
                column_count=d.column_count,
                columns_meta=d.columns_meta,
                is_training=d.is_training,
                status=d.status,
                parent_dataset_id=d.parent_dataset_id,
                created_at=d.created_at,
                updated_at=d.updated_at,
            )
            for d in datasets
        ],
        "meta": {"total": total, "offset": pagination["offset"], "limit": pagination["limit"]},
    }


@router.get("/{dataset_id}")
async def get_dataset(
    dataset_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> DatasetDetailResponse:
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return DatasetDetailResponse(
        id=dataset.id,
        workspace_id=dataset.workspace_id,
        uploader_id=dataset.uploader_id,
        name=dataset.name,
        original_filename=dataset.original_filename,
        file_format=dataset.file_format,
        file_size_bytes=dataset.file_size_bytes,
        description=dataset.description,
        row_count=dataset.row_count,
        column_count=dataset.column_count,
        columns_meta=dataset.columns_meta,
        is_training=dataset.is_training,
        status=dataset.status,
        profile=dataset.profile,
        cleaning_report=dataset.cleaning_report,
        ai_summary=dataset.ai_summary,
        hash_sha256=dataset.hash_sha256,
        chat_history=(dataset.chat_history or {}).get("messages", []) if isinstance(dataset.chat_history, dict) else [],
        parent_dataset_id=dataset.parent_dataset_id,
        recipe=dataset.recipe,
        created_at=dataset.created_at,
        updated_at=dataset.updated_at,
    )


@router.patch("/{dataset_id}")
async def update_dataset(
    dataset_id: uuid.UUID,
    body: DatasetUpdate,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("upload_data")),
) -> DatasetDetailResponse:
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    old_name = dataset.name

    if body.name is not None:
        dataset.name = body.name
    if body.is_training is not None:
        dataset.is_training = body.is_training
    if body.description_content is not None:
        dataset.description = body.description_content
    await db.commit()
    await db.refresh(dataset)

    # Cascade rename to derived models whose name contained the old dataset name
    if body.name is not None and body.name != old_name:
        from sqlalchemy import select as sa_select
        result = await db.execute(
            sa_select(Model).where(
                Model.workspace_id == workspace.id,
                Model.training_dataset_id == dataset_id,
            )
        )
        derived_models = result.scalars().all()
        for m in derived_models:
            if old_name in m.name:
                m.name = m.name.replace(old_name, body.name, 1)
        await db.commit()

    return DatasetDetailResponse(
        id=dataset.id,
        workspace_id=dataset.workspace_id,
        uploader_id=dataset.uploader_id,
        name=dataset.name,
        original_filename=dataset.original_filename,
        file_format=dataset.file_format,
        file_size_bytes=dataset.file_size_bytes,
        description=dataset.description,
        row_count=dataset.row_count,
        column_count=dataset.column_count,
        columns_meta=dataset.columns_meta,
        is_training=dataset.is_training,
        status=dataset.status,
        profile=dataset.profile,
        cleaning_report=dataset.cleaning_report,
        ai_summary=dataset.ai_summary,
        hash_sha256=dataset.hash_sha256,
        chat_history=(dataset.chat_history or {}).get("messages", []) if isinstance(dataset.chat_history, dict) else [],
        created_at=dataset.created_at,
        updated_at=dataset.updated_at,
    )


@router.get("/{dataset_id}/preview")
async def preview_dataset(
    dataset_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
    rows: int = 50,
    offset: int = 0,
) -> dict:
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    storage = StorageService()
    content = await storage.download(dataset.s3_key)

    if not content:
        return {
            "columns": [],
            "dtypes": {},
            "rows": [],
            "total_rows": 0,
            "offset": 0,
            "limit": rows,
        }

    if dataset.file_format == "csv":
        df = pd.read_csv(BytesIO(content))
    elif dataset.file_format == "parquet":
        df = pd.read_parquet(BytesIO(content))
    elif dataset.file_format in ("xlsx", "xls"):
        df = pd.read_excel(BytesIO(content))
    else:
        df = pd.read_json(BytesIO(content))

    total = len(df)
    df = df.iloc[offset : offset + rows]

    return {
        "columns": list(df.columns),
        "dtypes": {col: str(df[col].dtype) for col in df.columns},
        "rows": df.fillna("").to_dict(orient="records"),
        "total_rows": dataset.row_count or total,
        "offset": offset,
        "limit": rows,
    }


async def _load_full_dataframe(dataset: Dataset) -> pd.DataFrame:
    """The whole dataset as uploaded (column names as text)."""
    from app.services.profiling import _hashable
    from app.tasks.analysis import _load_dataframe

    content = await StorageService().download(dataset.s3_key)
    if not content:
        raise HTTPException(status_code=400, detail="The dataset file is not available.")
    try:
        df = _load_dataframe(content, (dataset.file_format or "csv").lower())
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    df.columns = [str(c) for c in df.columns]
    for col in df.columns:
        df[col] = _hashable(df[col])
    return df


@router.get("/{dataset_id}/target-analysis", summary="How each column relates to a target",
            description="Task the target implies, columns training would use or leave out, the strength of each "
                        "column's link to the target (Spearman, correlation ratio or Cramér's V, plus mutual "
                        "information) and chart data for the strongest ones.")
async def target_analysis(
    dataset_id: uuid.UUID,
    target: str = Query(..., min_length=1),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    from fastapi.concurrency import run_in_threadpool

    from app.services.target_analysis import TargetAnalysisError, analyze_target

    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")
    df = await _load_full_dataframe(dataset)
    try:
        return await run_in_threadpool(analyze_target, df, target)
    except TargetAnalysisError as e:
        raise HTTPException(status_code=422, detail=str(e))


async def _dataset_frame(dataset_id, workspace, db) -> tuple[Dataset, pd.DataFrame]:
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return dataset, await _load_full_dataframe(dataset)


def _csv_response(df: pd.DataFrame, filename: str):
    from fastapi.responses import Response

    return Response(content=df.to_csv(index=False).encode(), media_type="text/csv",
                    headers={"Content-Disposition": _attachment_header(filename)})


@router.get("/{dataset_id}/quality", summary="Data-quality score and issues, each with a recipe step that fixes it")
async def dataset_quality(
    dataset_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    from fastapi.concurrency import run_in_threadpool

    from app.services.profiling import clean_json
    from app.services.quality import check

    _, df = await _dataset_frame(dataset_id, workspace, db)
    return clean_json(await run_in_threadpool(check, df))


@router.get("/{dataset_id}/segments", summary="Groups of similar rows",
            description="`method`: kmeans (default), gmm, hierarchical, density (HDBSCAN, with noise) or dbscan (DBSCAN, eps from the k-distance knee). Picks the "
                        "number of groups (silhouette, or BIC for gmm) unless `k` is given; describes what sets each "
                        "group apart and returns a 2-D map of the rows. Save it via /analysis-models to score new files.")
async def dataset_segments(
    dataset_id: uuid.UUID,
    k: int | None = Query(None, ge=2, le=8),
    method: str = Query("kmeans", pattern="^(kmeans|gmm|hierarchical|density|dbscan)$"),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    from fastapi.concurrency import run_in_threadpool

    from app.services.segments import SegmentError, find_segments

    _, df = await _dataset_frame(dataset_id, workspace, db)
    try:
        report, _ = await run_in_threadpool(find_segments, df, k, method)
    except SegmentError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return report


@router.get("/{dataset_id}/segments/export", summary="The dataset with a segment column (CSV)")
async def export_segments(
    dataset_id: uuid.UUID,
    k: int | None = Query(None, ge=2, le=8),
    method: str = Query("kmeans", pattern="^(kmeans|gmm|hierarchical|density|dbscan)$"),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_data")),
):
    from fastapi.concurrency import run_in_threadpool

    from app.services.segments import SegmentError, find_segments

    dataset, df = await _dataset_frame(dataset_id, workspace, db)
    try:
        _, labels = await run_in_threadpool(find_segments, df, k, method)
    except SegmentError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return _csv_response(df.assign(segment=labels), f"{dataset.name or 'dataset'}_segments.csv")


@router.get("/{dataset_id}/anomalies", summary="Unusual rows (isolation forest)",
            description="Scores every row (higher = more unusual), flags those past the cut-off (or the share "
                        "asked for) and says which values make the top rows stand out.")
async def dataset_anomalies(
    dataset_id: uuid.UUID,
    share: float | None = Query(None, ge=0.001, le=0.2),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    from fastapi.concurrency import run_in_threadpool

    from app.services.segments import SegmentError, find_anomalies

    _, df = await _dataset_frame(dataset_id, workspace, db)
    try:
        report, _, _ = await run_in_threadpool(find_anomalies, df, share)
    except SegmentError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return report


@router.get("/{dataset_id}/anomalies/export", summary="The dataset with anomaly scores (CSV)")
async def export_anomalies(
    dataset_id: uuid.UUID,
    share: float | None = Query(None, ge=0.001, le=0.2),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_data")),
):
    from fastapi.concurrency import run_in_threadpool

    from app.services.segments import SegmentError, find_anomalies

    dataset, df = await _dataset_frame(dataset_id, workspace, db)
    try:
        _, scores, flagged = await run_in_threadpool(find_anomalies, df, share)
    except SegmentError as e:
        raise HTTPException(status_code=422, detail=str(e))
    out = df.assign(anomaly_score=np.round(scores, 6), is_anomaly=flagged)
    return _csv_response(out, f"{dataset.name or 'dataset'}_anomalies.csv")


@router.post("/{dataset_id}/analyze")
async def trigger_analysis(
    dataset_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("run_analysis")),
    user: User = Depends(get_current_user),
) -> dict:
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    dataset.status = JobStatus.PENDING
    await db.commit()

    await enqueue(analyze_dataset, str(dataset.id), user_id=str(user.id))
    return {"message": "Analysis pipeline started", "dataset_id": str(dataset_id)}


@router.get("/{dataset_id}/download")
async def download_dataset(
    dataset_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_data")),
):
    from fastapi.responses import StreamingResponse

    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    storage = StorageService()
    file_bytes = await storage.download(dataset.s3_key)

    ext = dataset.file_format.lower() if dataset.file_format else "csv"
    content_type_map = {
        "csv": "text/csv",
        "parquet": "application/octet-stream",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "json": "application/json",
    }
    content_type = content_type_map.get(ext, "application/octet-stream")
    filename = dataset.original_filename or f"{dataset.name}.{ext}"

    return StreamingResponse(
        iter([file_bytes]),
        media_type=content_type,
        headers={"Content-Disposition": _attachment_header(filename)},
    )


@router.get("/{dataset_id}/export/powerbi")
async def export_powerbi(
    dataset_id: uuid.UUID,
    model_id: uuid.UUID = Query(..., description="Model ID to export predictions for"),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_data")),
):
    """Export dataset as multi-sheet Excel for Power BI import.

    Sheets:
      - Raw Data:     original dataset rows
      - Predictions:  input_data + output_data + confidence + SHAP for the chosen model
      - Model Summary: model metadata and metrics
    """
    from fastapi.responses import StreamingResponse
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils.dataframe import dataframe_to_rows

    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    model = await db.get(Model, model_id)
    if not model or model.training_dataset_id != dataset.id:
        raise HTTPException(status_code=404, detail="Model not found for this dataset")

    # ── Sheet 1: Raw Data ──
    storage = StorageService()
    file_bytes = await storage.download(dataset.s3_key)
    ext = (dataset.file_format or "csv").lower()

    try:
        if ext == "parquet":
            raw_df = pd.read_parquet(BytesIO(file_bytes))
        elif ext == "xlsx":
            raw_df = pd.read_excel(BytesIO(file_bytes))
        elif ext == "json":
            raw_df = pd.read_json(BytesIO(file_bytes))
        else:
            raw_df = pd.read_csv(BytesIO(file_bytes))
    except Exception:
        raise HTTPException(status_code=422, detail="Failed to parse dataset file")

    # ── Sheet 2: Predictions ──
    q = (
        select(Prediction)
        .where(Prediction.model_id == model.id, Prediction.workspace_id == workspace.id)
        .order_by(Prediction.row_index.asc().nullslast(), Prediction.created_at.asc())
    )
    result = await db.execute(q)
    predictions = list(result.scalars().all())

    pred_rows = []
    for p in predictions:
        row: dict = {"prediction_id": str(p.id), "row_index": p.row_index}
        if isinstance(p.input_data, dict):
            for k, v in p.input_data.items():
                row[f"input_{k}"] = v
        if isinstance(p.output_data, dict):
            for k, v in p.output_data.items():
                row[f"output_{k}"] = v
        row["confidence"] = p.confidence
        if isinstance(p.shap_explanation, dict):
            top_shap = p.shap_explanation.get("top_features") or p.shap_explanation.get("feature_importance")
            if isinstance(top_shap, dict):
                for k, v in list(top_shap.items())[:5]:
                    row[f"shap_{k}"] = v
        pred_rows.append(row)

    pred_df = pd.DataFrame(pred_rows) if pred_rows else pd.DataFrame()

    # ── Sheet 3: Model Summary ──
    summary_data = {
        "Field": [
            "Model ID", "Name", "Version", "Task", "Algorithm", "Framework",
            "Target Column", "Features", "Status", "Created At",
            "Best Model (AutoML)", "Ensemble Size",
        ],
        "Value": [
            str(model.id),
            model.name,
            model.version,
            model.task.value if model.task else "",
            model.algorithm,
            model.framework,
            model.target_column,
            ", ".join(model.feature_columns) if model.feature_columns else "",
            model.status.value if model.status else "",
            model.created_at.strftime("%Y-%m-%d %H:%M:%S") if model.created_at else "",
            model.best_model_name or "",
            len(model.ensemble_models) if model.ensemble_models else "",
        ],
    }
    if model.metrics:
        for k, v in model.metrics.items():
            summary_data["Field"].append(f"Metric: {k}")
            summary_data["Value"].append(str(v))
    summary_df = pd.DataFrame(summary_data)

    # ── Build Excel ──
    header_font = Font(bold=True, color="FFFFFF", size=11)
    header_fill = PatternFill(start_color="1F4E79", end_color="1F4E79", fill_type="solid")
    header_align = Alignment(horizontal="center", vertical="center")
    thin_border = Border(
        left=Side(style="thin", color="D9D9D9"),
        right=Side(style="thin", color="D9D9D9"),
        top=Side(style="thin", color="D9D9D9"),
        bottom=Side(style="thin", color="D9D9D9"),
    )

    wb = Workbook()

    for sheet_name, df in [
        ("Raw Data", raw_df),
        ("Predictions", pred_df),
        ("Model Summary", summary_df),
    ]:
        ws = wb.active if sheet_name == "Raw Data" else wb.create_sheet()
        ws.title = sheet_name

        if df.empty:
            ws.append([f"No {sheet_name.lower()} available"])
            continue

        for r_idx, row in enumerate(dataframe_to_rows(df, index=False, header=True), 1):
            for c_idx, value in enumerate(row, 1):
                cell = ws.cell(row=r_idx, column=c_idx, value=value)
                cell.border = thin_border
                cell.alignment = Alignment(vertical="center")
                if r_idx == 1:
                    cell.font = header_font
                    cell.fill = header_fill
                    cell.alignment = header_align

        for col in ws.columns:
            max_len = 0
            col_letter = col[0].column_letter
            for cell in col:
                try:
                    max_len = max(max_len, len(str(cell.value or "")))
                except Exception:
                    pass
            ws.column_dimensions[col_letter].width = min(max_len + 4, 40)

    buf = BytesIO()
    wb.save(buf)
    wb.close()
    buf.seek(0)

    filename = f"{dataset.name}_{model.name}_powerbi.xlsx"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": _attachment_header(filename)},
    )


@router.get("/{dataset_id}/export/pptx")
async def export_pptx(
    dataset_id: uuid.UUID,
    model_id: uuid.UUID = Query(..., description="Model ID to include in presentation"),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_data")),
):
    """Generate a 12-slide analysis PowerPoint with charts and model results."""
    import traceback
    from fastapi.responses import StreamingResponse

    try:
        from app.services.presentation import build_presentation
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to load presentation module: {e}")

    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    model = await db.get(Model, model_id)
    if not model or model.training_dataset_id != dataset.id:
        raise HTTPException(status_code=404, detail="Model not found for this dataset")

    # ── Load raw data ──
    storage = StorageService()
    file_bytes = await storage.download(dataset.s3_key)
    ext = (dataset.file_format or "csv").lower()
    try:
        if ext == "parquet":
            raw_df = pd.read_parquet(BytesIO(file_bytes))
        elif ext == "xlsx":
            raw_df = pd.read_excel(BytesIO(file_bytes))
        elif ext == "json":
            raw_df = pd.read_json(BytesIO(file_bytes))
        else:
            raw_df = pd.read_csv(BytesIO(file_bytes))
    except Exception:
        raise HTTPException(status_code=422, detail="Failed to parse dataset file")

    # ── Load predictions ──
    q = (
        select(Prediction)
        .where(Prediction.model_id == model.id, Prediction.workspace_id == workspace.id)
        .order_by(Prediction.row_index.asc().nullslast(), Prediction.created_at.asc())
    )
    result = await db.execute(q)
    predictions = list(result.scalars().all())

    pred_rows = []
    for p in predictions:
        row: dict = {"prediction_id": str(p.id), "row_index": p.row_index}
        if isinstance(p.input_data, dict):
            for k, v in p.input_data.items():
                row[f"input_{k}"] = v
        if isinstance(p.output_data, dict):
            for k, v in p.output_data.items():
                row[f"output_{k}"] = v
        row["confidence"] = p.confidence
        if isinstance(p.shap_explanation, dict):
            top_shap = p.shap_explanation.get("top_features") or p.shap_explanation.get("feature_importance")
            if isinstance(top_shap, dict):
                for k, v in list(top_shap.items())[:5]:
                    row[f"shap_{k}"] = v
        pred_rows.append(row)

    # ── Build presentation ──
    profile = dataset.profile or {}

    try:
        pptx_buf = build_presentation(
            dataset_name=dataset.name or "Dataset",
            file_format=ext,
            file_size_bytes=dataset.file_size_bytes or 0,
            row_count=dataset.row_count,
            column_count=dataset.column_count,
            profile=profile,
            cleaning_report=dataset.cleaning_report,
            ai_summary=dataset.ai_summary,
            raw_df=raw_df,
            model_name=model.name,
            model_task=model.task.value if model.task else "regression",
            model_algorithm=model.algorithm,
            model_framework=model.framework,
            model_target=model.target_column,
            model_features=model.feature_columns or [],
            model_metrics=model.metrics or {},
            model_feature_importance=model.feature_importance,
            model_shap_values=model.shap_values,
            model_hyperparameters=model.hyperparameters or {},
            model_created_at=model.created_at.isoformat() if model.created_at else None,
            model_automl_details=model.automl_details,
            model_best_model_name=model.best_model_name,
            model_ensemble_models=model.ensemble_models,
            predictions=pred_rows,
        )
    except Exception as e:
        tb = traceback.format_exc()
        print(f"[PPTX EXPORT ERROR] {e}\n{tb}")
        raise HTTPException(status_code=500, detail=f"Presentation generation failed: {e}")

    filename = f"{dataset.name}_{model.name}_analysis.pptx"
    return StreamingResponse(
        iter([pptx_buf.getvalue()]),
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        headers={"Content-Disposition": _attachment_header(filename)},
    )


@router.get("/{dataset_id}/export/pptx-ai")
async def export_pptx_ai(
    dataset_id: uuid.UUID,
    model_id: uuid.UUID = Query(..., description="Model ID to include in presentation"),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_data")),
):
    """Analysis deck plus AI-written narrative slides (text only, no AI code)."""
    from fastapi.responses import StreamingResponse

    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    model = await db.get(Model, model_id)
    if not model or model.training_dataset_id != dataset.id:
        raise HTTPException(status_code=404, detail="Model not found for this dataset")

    # Load raw data
    storage = StorageService()
    file_bytes = await storage.download(dataset.s3_key)
    ext = (dataset.file_format or "csv").lower()
    try:
        if ext == "parquet":
            raw_df = pd.read_parquet(BytesIO(file_bytes))
        elif ext == "xlsx":
            raw_df = pd.read_excel(BytesIO(file_bytes))
        elif ext == "json":
            raw_df = pd.read_json(BytesIO(file_bytes))
        else:
            raw_df = pd.read_csv(BytesIO(file_bytes))
    except Exception:
        raise HTTPException(status_code=422, detail="Failed to parse dataset file")

    # Load predictions
    q = (
        select(Prediction)
        .where(Prediction.model_id == model.id, Prediction.workspace_id == workspace.id)
        .order_by(Prediction.row_index.asc().nullslast(), Prediction.created_at.asc())
    )
    result = await db.execute(q)
    predictions = list(result.scalars().all())

    pred_rows = []
    for p in predictions:
        row: dict = {"prediction_id": str(p.id), "row_index": p.row_index}
        if isinstance(p.input_data, dict):
            for k, v in p.input_data.items():
                row[f"input_{k}"] = v
        if isinstance(p.output_data, dict):
            for k, v in p.output_data.items():
                row[f"output_{k}"] = v
        pred_rows.append(row)

    profile = dataset.profile or {}

    # Resolve LLM kwargs — user configs first, then global settings
    user = await db.get(User, membership.user_id)
    llm_kwargs = {}
    if user:
        llm_kwargs = _resolve_llm_kwargs(user)
    if not llm_kwargs.get("api_key"):
        from app.core.config import settings as _settings
        if _settings.LLM_API_KEY:
            llm_kwargs = {
                "api_key": _settings.LLM_API_KEY,
                "base_url": _settings.LLM_BASE_URL,
                "model": _settings.LLM_MODEL,
            }

    # Build context for AI presentation
    dataset_context = {
        "name": dataset.name or "Dataset",
        "row_count": dataset.row_count,
        "column_count": dataset.column_count,
        "file_format": ext,
    }

    model_context = {
        "algorithm": model.algorithm,
        "task": model.task.value if model.task else "regression",
        "target": model.target_column,
        "metrics": model.metrics or {},
        "shap_values": model.shap_values or {},
    }

    # The AI only writes narrative text; the slides are always built by our
    # own template code. If the AI is unavailable the deck is still produced.
    ai_narrative = None
    if llm_kwargs.get("api_key"):
        try:
            from app.services.llm import LLMService
            from app.services.presentation import sanitize_ai_narrative
            llm = LLMService(**llm_kwargs)
            raw_narrative = await llm.generate_presentation_narrative(
                dataset_context=dataset_context,
                model_context=model_context,
                profile=profile,
            )
            ai_narrative = sanitize_ai_narrative(raw_narrative)
        except Exception:
            logger.warning("AI narrative generation failed; exporting without it", exc_info=True)
            ai_narrative = None

    from fastapi.concurrency import run_in_threadpool
    from app.services.presentation import build_presentation
    try:
        pptx_buf = await run_in_threadpool(
            build_presentation,
            dataset_name=dataset.name or "Dataset",
            file_format=ext,
            file_size_bytes=dataset.file_size_bytes or 0,
            row_count=dataset.row_count,
            column_count=dataset.column_count,
            profile=profile,
            cleaning_report=dataset.cleaning_report,
            ai_summary=dataset.ai_summary,
            raw_df=raw_df,
            model_name=model.name,
            model_task=model.task.value if model.task else "regression",
            model_algorithm=model.algorithm,
            model_framework=model.framework,
            model_target=model.target_column,
            model_features=model.feature_columns or [],
            model_metrics=model.metrics or {},
            model_feature_importance=model.feature_importance,
            model_shap_values=model.shap_values,
            model_hyperparameters=model.hyperparameters or {},
            model_created_at=model.created_at.isoformat() if model.created_at else None,
            model_automl_details=model.automl_details,
            model_best_model_name=model.best_model_name,
            model_ensemble_models=model.ensemble_models,
            predictions=pred_rows,
            ai_narrative=ai_narrative,
        )
        pptx_result = pptx_buf.getvalue()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Presentation generation failed: {e}")

    filename = f"{dataset.name}_{model.name}_ai_presentation.pptx"
    return StreamingResponse(
        iter([pptx_result]),
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        headers={"Content-Disposition": _attachment_header(filename)},
    )


@router.get("/{dataset_id}/notebook", summary="Download a Jupyter notebook",
            description="Reproduces the training run of `model_id` (default: the latest completed model trained "
                        "on this dataset) with the same columns, preprocessing, estimator, split and seed. "
                        "Without a trained model, an exploration-only notebook.")
async def generate_notebook(
    dataset_id: uuid.UUID,
    model_id: uuid.UUID | None = Query(default=None),
    exploration: bool = Query(default=False, description="Exploration only, even if models exist."),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
):
    import json

    import cloudpickle
    from fastapi.responses import StreamingResponse

    from app.services import notebook as nb

    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    model = None
    if model_id is not None:
        model = await db.get(Model, model_id)
        if not model or model.workspace_id != workspace.id or model.training_dataset_id != dataset.id:
            raise HTTPException(status_code=404, detail="Model not found for this dataset")
        if model.status != JobStatus.COMPLETED or not model.model_s3_key:
            raise HTTPException(status_code=400, detail="This model has not finished training.")
    elif not exploration:
        model = await db.scalar(
            select(Model).where(
                Model.workspace_id == workspace.id, Model.training_dataset_id == dataset.id,
                Model.status == JobStatus.COMPLETED, Model.model_s3_key.is_not(None),
            ).order_by(Model.created_at.desc()).limit(1)
        )

    notebook = None
    if model is not None:
        try:
            artifacts = cloudpickle.loads(await StorageService().download(model.model_s3_key))
            if not hasattr(artifacts.get("pipeline"), "predict"):
                raise ValueError("old model format")
            parent, joined = None, {}
            if dataset.parent_dataset_id and (dataset.recipe or {}).get("steps"):
                parent = await db.get(Dataset, dataset.parent_dataset_id)
                for step in dataset.recipe["steps"]:
                    if isinstance(step, dict) and step.get("op") == "join":
                        other = await db.get(Dataset, uuid.UUID(str(step.get("dataset_id"))))
                        if other and other.workspace_id == workspace.id:
                            joined[str(other.id)] = f"{other.name}.{other.file_format}"
            notebook = nb.model_notebook(dataset, model, artifacts, parent=parent, joined_files=joined)
            filename = f"{model.name}_v{model.version}.ipynb"
        except Exception as e:
            if model_id is not None:
                raise HTTPException(status_code=400, detail="This model's file can't be read; retrain it.") from e
            logger.warning("Notebook: model %s unreadable, falling back to exploration", model.id)
    if notebook is None:
        notebook = nb.exploration_notebook(dataset, dataset.profile or {})
        filename = f"{dataset.name or 'dataset'}_exploration.ipynb"

    content = json.dumps(notebook, indent=1).encode()
    return StreamingResponse(
        iter([content]),
        media_type="application/x-ipynb+json",
        headers={"Content-Disposition": _attachment_header(filename)},
    )


def _markdown_text(value: str) -> str:
    """One line of user text, safe to drop into a notebook markdown cell."""
    import html
    return html.escape(" ".join(str(value).split()), quote=True).replace("`", "&#96;")


def _attachment_header(filename: str) -> str:
    """Content-Disposition value that can't be broken by quotes or newlines."""
    from urllib.parse import quote
    cleaned = " ".join(str(filename).split())
    ascii_name = "".join(ch if ch.isascii() and ch.isprintable() and ch not in '"\\;' else "_" for ch in cleaned) or "download"
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(cleaned, safe='')}"


def _md_cell(lines: list[str]) -> dict:
    """Create a markdown cell."""
    return {"cell_type": "markdown", "metadata": {}, "source": lines}


def _code_cell(lines: list[str]) -> dict:
    """Create a code cell."""
    return {"cell_type": "code", "metadata": {}, "source": lines, "execution_count": None, "outputs": []}


@router.get("/{dataset_id}/lineage")
async def get_lineage(
    dataset_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
):
    from app.models.model import Model

    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    result = await db.execute(
        select(Model)
        .where(Model.workspace_id == workspace.id, Model.training_dataset_id == dataset_id)
        .order_by(Model.created_at.desc())
    )
    models = result.scalars().all()

    return {
        "dataset": {
            "id": str(dataset.id),
            "name": dataset.name,
            "created_at": dataset.created_at.isoformat() if dataset.created_at else None,
            "uploader_id": str(dataset.uploader_id) if dataset.uploader_id else None,
        },
        "models_trained": [
            {
                "id": str(m.id),
                "name": m.name,
                "algorithm": m.algorithm,
                "status": m.status,
                "metrics": m.metrics,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in models
        ],
        "upstream": [],
    }


@router.delete("/{dataset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_dataset(
    dataset_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("delete_data")),
):
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    storage = StorageService()
    await storage.delete(dataset.s3_key)
    if dataset.description_file_key:
        await storage.delete(dataset.description_file_key)

    await db.delete(dataset)
    await db.commit()


@router.post("/{dataset_id}/chat", response_model=ChatResponse)
async def chat_about_dataset(
    dataset_id: uuid.UUID,
    request: ChatRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
    user: User = Depends(get_current_user),
):
    from datetime import datetime, timezone
    from app.services.llm import LLMService

    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    if dataset.status != JobStatus.COMPLETED:
        raise HTTPException(status_code=400, detail="Dataset analysis must complete before chatting")

    raw_history = dataset.chat_history if isinstance(dataset.chat_history, dict) else {}
    history = raw_history.get("messages", [])

    df = None
    sample_rows = []
    try:
        df = await _load_full_dataframe(dataset)
        sample_rows = df.head(5).astype(object).where(df.head(5).notna(), "").to_dict(orient="records")
    except Exception:
        logger.warning("Chat: dataset file unavailable; answering from the profile", exc_info=True)

    profile = dataset.profile or {}
    dataset_context = {
        "name": dataset.name,
        "description": dataset.description,
        "row_count": dataset.row_count,
        "column_count": dataset.column_count,
        "columns": profile.get("columns", []),
        "correlations": profile.get("correlations", {}),
        "sample_rows": sample_rows,
        "ai_summary": dataset.ai_summary or {},
    }

    llm_kwargs: dict = _resolve_llm_kwargs(user)
    llm = LLMService(**llm_kwargs)
    reply = await llm.chat_about_dataset(request.message, dataset_context, history, df=df)

    from sqlalchemy import update as sa_update

    now = datetime.now(timezone.utc).isoformat()
    history.append({"role": "user", "content": request.message, "timestamp": now})
    history.append({"role": "assistant", "content": reply, "timestamp": now})

    await db.execute(
        sa_update(Dataset)
        .where(Dataset.id == dataset_id)
        .values(chat_history={"messages": history})
    )
    await db.commit()

    return ChatResponse(
        reply=reply,
        history=[ChatMessage(**m) for m in history],
    )


@router.delete("/{dataset_id}/chat", status_code=status.HTTP_200_OK)
async def clear_chat_history(
    dataset_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
):
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    from sqlalchemy import update as sa_update
    await db.execute(
        sa_update(Dataset)
        .where(Dataset.id == dataset_id)
        .values(chat_history={"messages": []})
    )
    await db.commit()
    return {"message": "Chat history cleared"}
