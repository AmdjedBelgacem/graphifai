from enum import StrEnum, auto


class WorkspaceType(StrEnum):
    PUBLIC = "public"
    PRIVATE = "private"


class Role(StrEnum):
    OWNER = "owner"
    ADMIN = "admin"
    MODELER = "modeler"
    ANALYST = "analyst"
    VIEWER = "viewer"


class ModelTask(StrEnum):
    REGRESSION = "regression"
    CLASSIFICATION = "classification"


class JobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


ROLE_PERMISSIONS: dict[Role, set[str]] = {
    Role.OWNER: {
        "upload_data", "run_analysis", "train_models", "deploy_models",
        "view_predictions", "manage_members", "manage_workspace",
        "delete_data", "export_data", "view_all",
    },
    Role.ADMIN: {
        "upload_data", "run_analysis", "train_models", "deploy_models",
        "view_predictions", "manage_members",
    },
    Role.MODELER: {
        "upload_data", "run_analysis", "train_models", "deploy_models",
        "view_predictions",
    },
    Role.ANALYST: {
        "upload_data", "run_analysis", "view_predictions", "export_data",
    },
    Role.VIEWER: {
        "view_predictions",
    },
}
