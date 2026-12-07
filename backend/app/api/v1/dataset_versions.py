from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RBACRequire, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.dataset import Dataset
from app.models.dataset_version import DatasetVersion
from app.models.membership import Membership
from app.models.workspace import Workspace
from app.schemas.dataset_version import DatasetVersionResponse, VersionDiffResponse
from app.services.dataset_version_service import diff_versions

router = APIRouter()


@router.get("/{dataset_id}/versions")
async def list_versions(
    dataset_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> list[DatasetVersionResponse]:
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    result = await db.execute(
        select(DatasetVersion)
        .where(DatasetVersion.dataset_id == dataset_id)
        .order_by(DatasetVersion.version_number.desc())
    )
    return [
        DatasetVersionResponse(
            id=v.id, dataset_id=v.dataset_id, version_number=v.version_number,
            file_format=v.file_format, file_size_bytes=v.file_size_bytes,
            row_count=v.row_count, column_count=v.column_count,
            columns_meta=v.columns_meta, hash_sha256=v.hash_sha256,
            change_summary=v.change_summary, created_by=v.created_by,
            created_at=v.created_at, updated_at=v.updated_at,
        )
        for v in result.scalars().all()
    ]


@router.get("/{dataset_id}/versions/{version_id}")
async def get_version(
    dataset_id: uuid.UUID,
    version_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> DatasetVersionResponse:
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    version = await db.get(DatasetVersion, version_id)
    if not version or version.dataset_id != dataset_id:
        raise HTTPException(status_code=404, detail="Version not found")

    return DatasetVersionResponse(
        id=version.id, dataset_id=version.dataset_id, version_number=version.version_number,
        file_format=version.file_format, file_size_bytes=version.file_size_bytes,
        row_count=version.row_count, column_count=version.column_count,
        columns_meta=version.columns_meta, hash_sha256=version.hash_sha256,
        change_summary=version.change_summary, created_by=version.created_by,
        created_at=version.created_at, updated_at=version.updated_at,
    )


@router.get("/{dataset_id}/versions/{v1_id}/diff/{v2_id}")
async def version_diff(
    dataset_id: uuid.UUID,
    v1_id: uuid.UUID,
    v2_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> VersionDiffResponse:
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")

    v1 = await db.get(DatasetVersion, v1_id)
    v2 = await db.get(DatasetVersion, v2_id)
    if not v1 or not v2 or v1.dataset_id != dataset_id or v2.dataset_id != dataset_id:
        raise HTTPException(status_code=404, detail="Version not found")

    return await diff_versions(db, v1, v2)
