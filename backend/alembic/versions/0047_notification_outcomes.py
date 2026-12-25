"""Marketing outcomes, frozen translated copy and SES feedback."""

from alembic import op

revision = "0047_notification_outcomes"
down_revision = "0046_communications"
branch_labels = None
depends_on = None


def upgrade():
    # On new databases the baseline loads the current Notification model.
    op.execute("""
        ALTER TABLE notifications
        ADD COLUMN IF NOT EXISTS conversions jsonb NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS experiment_action_at timestamptz,
        ADD COLUMN IF NOT EXISTS email_key varchar(64),
        ADD COLUMN IF NOT EXISTS email_feedback varchar(20),
        ADD COLUMN IF NOT EXISTS feedback_at timestamptz,
        ADD CONSTRAINT ck_notify_feedback CHECK (email_feedback IN
        ('DELIVERY','TRANSIENT','UNDETERMINED','PERMANENT','COMPLAINT'))
    """)
    op.execute("""
        ALTER TABLE notification_campaigns ADD COLUMN translations jsonb NOT NULL DEFAULT '{}'
    """)
    op.execute("""
        GRANT UPDATE (conversions,experiment_action_at,email_key,email_feedback,feedback_at)
        ON notifications TO bharatpath_app
    """)
    op.execute("""
        CREATE INDEX ix_notify_attribution ON notifications(user_id, sent_at DESC)
        WHERE policy->>'topic'='marketing'
    """)
    op.execute("""
        CREATE INDEX ix_notify_ses_ref ON notifications(provider_ref)
        WHERE provider='ses' AND channel='EMAIL'
    """)
    op.execute("""
        CREATE INDEX ix_notify_email_stop ON notifications(email_key)
        WHERE email_feedback IN ('PERMANENT','COMPLAINT')
    """)


def downgrade():
    op.execute("""
        ALTER TABLE notifications DROP COLUMN conversions, DROP COLUMN experiment_action_at,
        DROP COLUMN email_key, DROP COLUMN email_feedback, DROP COLUMN feedback_at
    """)
    op.execute("DROP INDEX ix_notify_attribution")
    op.execute("DROP INDEX ix_notify_ses_ref")
    op.execute("ALTER TABLE notification_campaigns DROP COLUMN translations")
