"""Explicit delivery policy, recipient engagement and reviewed campaigns."""

from alembic import op

revision = "0046_communications"
down_revision = "0045_job_ranking"
branch_labels = None
depends_on = None


def permissions(up):
    from app.core.staff_permissions import GRANTABLE

    keys = sorted(k for k in GRANTABLE if up or not k.startswith("communications."))
    op.execute(
        "ALTER TABLE staff_role_permissions DROP CONSTRAINT ck_staff_role_permissions_grantable"
    )
    op.execute(
        "ALTER TABLE staff_role_permissions ADD CONSTRAINT ck_staff_role_permissions_grantable CHECK (permission IN ("
        + ",".join(repr(k) for k in keys)
        + "))"
    )


def upgrade():
    permissions(True)
    op.execute("""CREATE TABLE notification_campaigns (
        id uuid PRIMARY KEY, author_id uuid REFERENCES users(id) ON DELETE SET NULL,
        approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
        published_by uuid REFERENCES users(id) ON DELETE SET NULL,
        title varchar(45) NOT NULL, body varchar(120) NOT NULL, purpose text NOT NULL,
        destination text NOT NULL, audience text NOT NULL, reason varchar(200) NOT NULL,
        status text NOT NULL DEFAULT 'DRAFT', created_at timestamptz NOT NULL DEFAULT now(),
        scheduled_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
        tested_at timestamptz, approved_at timestamptz, published_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(), request_key uuid NOT NULL,
        UNIQUE(author_id,request_key), CHECK(expires_at>scheduled_at)
    )""")
    op.execute("CREATE INDEX ix_campaign_schedule ON notification_campaigns(status,scheduled_at)")
    op.execute("""ALTER TABLE notifications
        ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES notification_campaigns(id),
        ADD COLUMN IF NOT EXISTS policy jsonb NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS push_after timestamptz,
        ADD COLUMN IF NOT EXISTS email_after timestamptz,
        ADD COLUMN IF NOT EXISTS expires_at timestamptz,
        ADD COLUMN IF NOT EXISTS displayed_at timestamptz,
        ADD COLUMN IF NOT EXISTS opened_at timestamptz,
        ADD COLUMN IF NOT EXISTS push_opened_at timestamptz,
        ADD COLUMN IF NOT EXISTS dismissed_at timestamptz,
        ADD COLUMN IF NOT EXISTS group_key text""")
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_campaign_person ON notifications(campaign_id,user_id) WHERE campaign_id IS NOT NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_notify_due ON notifications(push_after) WHERE push_after IS NOT NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_notify_group ON notifications(user_id,group_key) WHERE group_key IS NOT NULL"
    )
    op.execute(
        "ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS options jsonb NOT NULL DEFAULT '{}', ADD COLUMN IF NOT EXISTS consent_history jsonb NOT NULL DEFAULT '[]'"
    )
    op.execute("ALTER TABLE push_deliveries DROP CONSTRAINT ck_push_deliveries_state")
    op.execute(
        "ALTER TABLE push_deliveries ADD CONSTRAINT ck_push_deliveries_state CHECK (state IN ('PENDING','FAILED','SENT','SKIPPED'))"
    )
    # The old sender must not replay a historical inbox after the cutover.
    op.execute(
        "UPDATE push_deliveries SET state='SKIPPED',failure_code='policy_cutover' WHERE state='PENDING'"
    )
    op.execute(
        "GRANT UPDATE (push_after,displayed_at,opened_at,push_opened_at,dismissed_at,email_after) ON notifications TO bharatpath_app"
    )
    op.execute("GRANT SELECT,INSERT,UPDATE ON notification_campaigns TO bharatpath_app")
    op.execute("REVOKE DELETE ON notification_campaigns FROM bharatpath_app")


def downgrade():
    op.execute("UPDATE push_deliveries SET state='FAILED' WHERE state='SKIPPED'")
    op.execute("ALTER TABLE push_deliveries DROP CONSTRAINT ck_push_deliveries_state")
    op.execute(
        "ALTER TABLE push_deliveries ADD CONSTRAINT ck_push_deliveries_state CHECK (state IN ('PENDING','FAILED','SENT'))"
    )
    op.execute(
        "ALTER TABLE notification_preferences DROP COLUMN options, DROP COLUMN consent_history"
    )
    op.execute(
        "ALTER TABLE notifications DROP COLUMN campaign_id,DROP COLUMN policy,DROP COLUMN push_after,DROP COLUMN email_after,DROP COLUMN expires_at,DROP COLUMN displayed_at,DROP COLUMN opened_at,DROP COLUMN push_opened_at,DROP COLUMN dismissed_at,DROP COLUMN group_key"
    )
    op.execute("DROP TABLE notification_campaigns")
    op.execute("DELETE FROM staff_role_permissions WHERE permission LIKE 'communications.%'")
    permissions(False)
