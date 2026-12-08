from fastapi import APIRouter

from app.api.v1 import (
    auth, workspaces, datasets, models, predictions, admin, api_keys, shap, serve,
    user_settings, storage, graphai, notifications, pipeline_schedules,
    dataset_versions, training_progress, statistics, recipes, monitoring, analysis_models,
    competitions, kaggle, tutorial, platform,
)

api_router = APIRouter()

api_router.include_router(
    auth.router, prefix="/auth", tags=["Authentication"],
)
api_router.include_router(
    user_settings.router, prefix="/auth/me", tags=["User Settings"],
)
api_router.include_router(
    kaggle.router, prefix="/auth/me/kaggle", tags=["Kaggle"],
)
api_router.include_router(
    tutorial.me_router, prefix="/auth/me/tutorial", tags=["Tutorial"],
)
api_router.include_router(
    workspaces.router, prefix="/workspaces", tags=["Workspaces"],
)
api_router.include_router(
    tutorial.router, prefix="/workspaces/{workspace_slug}/tutorial", tags=["Tutorial"],
)
api_router.include_router(  # before datasets: /datasets/recipe/... must not match /datasets/{dataset_id}
    recipes.router, prefix="/workspaces/{workspace_slug}/datasets",
    tags=["Data Preparation"],
)
api_router.include_router(
    datasets.router, prefix="/workspaces/{workspace_slug}/datasets",
    tags=["Datasets"],
)
api_router.include_router(
    dataset_versions.router, prefix="/workspaces/{workspace_slug}/datasets",
    tags=["Dataset Versions"],
)
api_router.include_router(
    models.router, prefix="/workspaces/{workspace_slug}/models",
    tags=["Models"],
)
api_router.include_router(
    monitoring.router, prefix="/workspaces/{workspace_slug}/models",
    tags=["Monitoring & Deployment"],
)
api_router.include_router(
    shap.router, prefix="/workspaces/{workspace_slug}/models",
    tags=["SHAP Explanations"],
)
api_router.include_router(
    statistics.router, prefix="/workspaces/{workspace_slug}/statistics",
    tags=["Statistics"],
)
api_router.include_router(
    analysis_models.router, prefix="/workspaces/{workspace_slug}/analysis-models",
    tags=["Saved Segments & Anomaly Detectors"],
)
api_router.include_router(
    competitions.router, prefix="/workspaces/{workspace_slug}/competitions",
    tags=["Competition Mode"],
)
api_router.include_router(
    predictions.router, prefix="/workspaces/{workspace_slug}/predictions",
    tags=["Predictions"],
)
api_router.include_router(
    api_keys.router, prefix="/workspaces/{workspace_slug}/api-keys",
    tags=["API Keys"],
)
api_router.include_router(
    serve.router, prefix="",
    tags=["Model Serving"],
)
api_router.include_router(
    storage.router, tags=["Storage"],
)
api_router.include_router(
    admin.router, prefix="/admin", tags=["Admin"],
)
api_router.include_router(
    graphai.router, prefix="/workspaces/{workspace_slug}",
    tags=["Graphai"],
)
api_router.include_router(
    notifications.router, prefix="/notifications", tags=["Notifications"],
)
api_router.include_router(
    pipeline_schedules.router, prefix="/workspaces/{workspace_slug}/schedules",
    tags=["Pipeline Schedules"],
)
api_router.include_router(
    training_progress.router, tags=["Training Progress"],
)
api_router.include_router(platform.router)
