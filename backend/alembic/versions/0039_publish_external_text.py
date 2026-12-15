"""External jobs: show the full description of a scraped job unless staff hid it.

The read has always stored a posting's full text, but `publish_description` defaulted to
false, so every board served an empty description and the page said to read it on the
company's site. From now on a source publishes by default and staff switch a company off.

Existing sources are moved to the new default, except one staff deliberately hid: every
toggle is an `audit_events` row (`hide_descriptions`), and a source whose switch is off with
such a row had its last word said by a person, not by the old default.

Not reversible in meaning -- the old state is not recorded for the sources this changes.
"""

from alembic import op

revision = "0039_publish_external_text"
down_revision = "0038_external_jobs_pipeline"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE external_job_sources AS s
           SET config = s.config || '{"publish_description": true}'::jsonb
         WHERE coalesce(s.config ->> 'publish_description', 'false') <> 'true'
           AND NOT EXISTS (
                 SELECT 1
                   FROM audit_events AS a
                  WHERE a.target_type = 'external_jobs'
                    AND a.target_id = s.id::text
                    AND a.metadata ->> 'operation' = 'hide_descriptions'
               )
        """
    )


def downgrade() -> None:
    # The sources this changed are not recorded, so there is nothing to put back.
    pass
