from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dataset_version import DatasetVersion
from app.schemas.dataset_version import VersionDiffResponse


async def diff_versions(
    db: AsyncSession,
    version_a: DatasetVersion,
    version_b: DatasetVersion,
) -> VersionDiffResponse:
    cols_a = set(c.get("name", "") for c in (version_a.columns_meta or []) if isinstance(c, dict))
    cols_b = set(c.get("name", "") for c in (version_b.columns_meta or []) if isinstance(c, dict))

    columns_added = sorted(cols_b - cols_a)
    columns_removed = sorted(cols_a - cols_b)
    columns_changed = sorted(
        c for c in (cols_a & cols_b)
        if _col_changed(version_a.columns_meta or [], version_b.columns_meta or [], c)
    )

    row_diff = None
    if version_a.row_count is not None and version_b.row_count is not None:
        row_diff = version_b.row_count - version_a.row_count

    col_diff = None
    if version_a.column_count is not None and version_b.column_count is not None:
        col_diff = version_b.column_count - version_a.column_count

    profile_changes = {}
    if version_a.profile and version_b.profile:
        for key in version_b.profile:
            if key not in ("columns",):
                if version_a.profile.get(key) != version_b.profile.get(key):
                    profile_changes[key] = {
                        "before": version_a.profile.get(key),
                        "after": version_b.profile.get(key),
                    }

    return VersionDiffResponse(
        version_a=version_a.version_number,
        version_b=version_b.version_number,
        row_count_changed=row_diff,
        column_count_changed=col_diff,
        columns_added=columns_added,
        columns_removed=columns_removed,
        columns_changed=columns_changed,
        profile_changes=profile_changes,
    )


def _col_changed(meta_a: list | dict, meta_b: list | dict, col_name: str) -> bool:
    dict_a = {c.get("name", ""): c for c in meta_a} if isinstance(meta_a, list) else meta_a
    dict_b = {c.get("name", ""): c for c in meta_b} if isinstance(meta_b, list) else meta_b
    col_a = dict_a.get(col_name, {})
    col_b = dict_b.get(col_name, {})
    if isinstance(col_a, dict) and isinstance(col_b, dict):
        for key in ("dtype", "mean", "missing_pct", "unique_count"):
            if col_a.get(key) != col_b.get(key):
                return True
    return False
