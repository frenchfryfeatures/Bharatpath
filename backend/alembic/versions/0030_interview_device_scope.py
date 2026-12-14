"""Scope interview device checks to the client session."""

from alembic import op

revision = "0030_interview_device_scope"
down_revision = "0029_support_conversations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE device_checks ADD COLUMN IF NOT EXISTS device_scope UUID")
    op.create_index(
        "ix_device_checks_user_scope_checked",
        "device_checks",
        ["user_id", "device_scope", "checked_at"],
        if_not_exists=True,
    )


def downgrade() -> None:
    op.drop_index("ix_device_checks_user_scope_checked", table_name="device_checks")
    op.drop_column("device_checks", "device_scope")
