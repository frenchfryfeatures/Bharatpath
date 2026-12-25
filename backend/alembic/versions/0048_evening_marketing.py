"""Recent app foreground on a registered phone, for optional evening sends."""

from alembic import op

revision = "0048_evening_marketing"
down_revision = "0047_notification_outcomes"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE push_devices ADD COLUMN IF NOT EXISTS foreground_at timestamptz")
    op.execute("GRANT UPDATE (foreground_at) ON push_devices TO bharatpath_app")
    op.execute("""CREATE INDEX ix_marketing_history ON notifications(user_id, created_at DESC)
        WHERE policy->>'topic'='marketing'""")


def downgrade():
    op.execute("DROP INDEX ix_marketing_history")
    op.execute("ALTER TABLE push_devices DROP COLUMN foreground_at")
