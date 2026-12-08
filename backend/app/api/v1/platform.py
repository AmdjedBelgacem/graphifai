"""What this deployment can do, for the pages (no login needed: nothing here is private).

Locally everything is on and nothing is capped. The hosted test deployment (Vercel + Supabase)
lowers job budgets so each job fits in one function call, turns scheduled pipelines and live
training progress off, and has the browser upload files straight to storage.
"""
from __future__ import annotations

from fastapi import APIRouter

from app.core.config import settings

router = APIRouter(tags=["Platform"])


@router.get("/platform")
async def platform() -> dict:
    hosted = settings.hosted
    return {
        "hosted": hosted,
        "limits": {
            "train_time_budget_max": settings.HOSTED_TRAIN_BUDGET if hosted else 1800,
            "competition_time_budget_max": settings.HOSTED_COMPETITION_BUDGET if hosted else 2700,
            "competition_folds_max": settings.HOSTED_COMPETITION_FOLDS if hosted else 10,
            "upload_mb_max": settings.SUPABASE_MAX_UPLOAD_MB if hosted else settings.MAX_UPLOAD_SIZE // (1024 * 1024),
            "job_seconds_max": settings.JOB_TIME_LIMIT if hosted else None,
        },
        "features": {
            "schedules": not hosted,
            "live_progress": not hosted,
            "direct_upload": hosted,
            "pretrained_networks": not hosted,
        },
    }
