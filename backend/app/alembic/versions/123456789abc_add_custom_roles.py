"""add custom_roles table + custom_role_id to memberships

Revision ID: 123456789abc
Revises: 710c8cd8a1d1
Create Date: 2026-07-01 12:00:00.000000
"""
import json

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql import table, column

revision = "123456789abc"
down_revision = "710c8cd8a1d1"
branch_labels = None
depends_on = None


BUILTIN_PERMISSIONS = {
    "owner": [
        "view_data", "upload_data", "delete_data", "export_data", "run_analysis",
        "view_models", "train_models", "deploy_models", "delete_models",
        "view_predictions", "run_predictions", "export_predictions",
        "view_members", "manage_members", "manage_roles",
        "manage_workspace", "manage_billing", "delete_workspace",
    ],
    "admin": [
        "view_data", "upload_data", "delete_data", "export_data", "run_analysis",
        "view_models", "train_models", "deploy_models", "delete_models",
        "view_predictions", "run_predictions", "export_predictions",
        "view_members", "manage_members", "manage_roles",
    ],
    "modeler": [
        "view_data", "upload_data", "export_data", "run_analysis",
        "view_models", "train_models", "deploy_models",
        "view_predictions", "run_predictions", "export_predictions",
        "view_members",
    ],
    "analyst": [
        "view_data", "upload_data", "export_data", "run_analysis",
        "view_models",
        "view_predictions", "run_predictions", "export_predictions",
        "view_members",
    ],
    "viewer": [
        "view_data", "view_models", "view_predictions", "view_members",
    ],
}

ROLE_COLORS = {
    "owner": "#f59e0b",
    "admin": "#8b5cf6",
    "modeler": "#0ea5e9",
    "analyst": "#14b8a6",
    "viewer": "#6b7280",
}


def upgrade() -> None:
    op.create_table(
        "roles",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "workspace_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("name", sa.String(128), nullable=False),
        sa.Column("permissions", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("is_system", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("color", sa.String(7), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("workspace_id", "name", name="uq_role_name_per_workspace"),
    )

    op.add_column(
        "memberships",
        sa.Column("custom_role_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_membership_custom_role",
        "memberships", "roles",
        ["custom_role_id"], ["id"],
        ondelete="SET NULL",
    )

    # Data migration: seed built-in roles for existing workspaces
    conn = op.get_bind()
    workspaces = conn.execute(
        sa.text("SELECT id FROM workspaces WHERE is_archived = false")
    ).fetchall()

    roles_table = table(
        "roles",
        column("id", postgresql.UUID),
        column("workspace_id", postgresql.UUID),
        column("name", sa.String),
        column("permissions", postgresql.JSONB),
        column("is_system", sa.Boolean),
        column("color", sa.String),
    )

    for (ws_id,) in workspaces:
        for role_name in ["owner", "admin", "modeler", "analyst", "viewer"]:
            conn.execute(
                sa.text(
                    """INSERT INTO roles (id, workspace_id, name, permissions, is_system, color)
                       VALUES (gen_random_uuid(), :ws_id, :name, CAST(:perms AS JSONB), true, :color)"""
                ),
                {
                    "ws_id": ws_id,
                    "name": role_name,
                    "perms": json.dumps(BUILTIN_PERMISSIONS[role_name]),
                    "color": ROLE_COLORS[role_name],
                },
            )

    # Set custom_role_id on each membership to match its role enum
    conn.execute(
        sa.text(
            """UPDATE memberships m
               SET custom_role_id = r.id
               FROM roles r
               WHERE r.workspace_id = m.workspace_id
                 AND r.name = m.role::text
                 AND m.custom_role_id IS NULL"""
        )
    )


def downgrade() -> None:
    op.drop_constraint("fk_membership_custom_role", "memberships", type_="foreignkey")
    op.drop_column("memberships", "custom_role_id")
    op.drop_table("roles")
