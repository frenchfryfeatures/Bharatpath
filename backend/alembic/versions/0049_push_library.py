"""Install the same immutable initial catalogue on every database upgrade."""

import json
from pathlib import Path

import sqlalchemy as sa
from alembic import op

revision = "0049_push_library"
down_revision = "0048_evening_marketing"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE notification_automations (
            code varchar(64) PRIMARY KEY,
            live jsonb, draft jsonb, author uuid, reviewer uuid,
            paused boolean NOT NULL DEFAULT false,
            version integer NOT NULL DEFAULT 1,
            revision integer NOT NULL DEFAULT 1,
            updated_at timestamptz NOT NULL DEFAULT now(),
            CHECK (live IS NOT NULL OR revision=0),
            CHECK (reviewer IS NULL OR (author IS NOT NULL AND reviewer<>author))
        )
    """)
    op.execute("""
        CREATE TABLE notification_automation_versions (
            code varchar(64) REFERENCES notification_automations(code),
            revision integer NOT NULL, config jsonb NOT NULL,
            author uuid, reviewer uuid, publisher uuid,
            published_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY(code,revision)
        )
    """)
    seed = (Path(__file__).resolve().parents[1] / "assets" / "push_v1.json").read_text("utf8")
    if len(json.loads(seed)) != 240:
        raise ValueError("Incomplete notification catalogue")
    op.get_bind().execute(
        sa.text("""
        INSERT INTO notification_automations(code,live)
        SELECT key,value FROM jsonb_each(CAST(:seed AS jsonb))
    """),
        {"seed": seed},
    )
    op.execute("""INSERT INTO notification_automation_versions(code,revision,config)
        SELECT code,revision,live FROM notification_automations""")
    op.execute("GRANT SELECT,INSERT,UPDATE ON notification_automations TO bharatpath_app")
    op.execute("REVOKE DELETE ON notification_automations FROM bharatpath_app")
    op.execute("GRANT SELECT,INSERT ON notification_automation_versions TO bharatpath_app")
    op.execute("REVOKE UPDATE,DELETE ON notification_automation_versions FROM bharatpath_app")
    op.execute("""CREATE INDEX ix_automation_stats ON notifications(created_at)
        WHERE policy ? 'automation'""")


def downgrade() -> None:
    op.execute("DROP INDEX ix_automation_stats")
    op.execute("DROP TABLE notification_automation_versions")
    op.execute("DROP TABLE notification_automations")
