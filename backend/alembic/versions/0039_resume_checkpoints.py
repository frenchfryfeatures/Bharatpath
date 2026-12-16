"""Record primary resume publications independently from uploads and scores."""

from alembic import op

revision = "0039_resume_checkpoints"
down_revision = "0038_score_usage"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS resume_checkpoints (
          version_id uuid PRIMARY KEY REFERENCES resume_versions(id) ON DELETE CASCADE,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          number integer NOT NULL CHECK (number > 0),
          reason varchar(20) NOT NULL,
          restored_from integer,
          professional jsonb, publication jsonb,
          label varchar(80) NOT NULL DEFAULT '',
          bookmarked boolean NOT NULL DEFAULT false,
          saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          UNIQUE(user_id, number)
        )
    """)
    # Never promote an unreviewed upload. The explicit primary sorts last even
    # if the user subsequently assessed an older document.
    op.execute("""
        WITH candidates AS (
          SELECT v.*, p.career,
            COALESCE(p.primary_resume_id,
              first_value(v.id) OVER (PARTITION BY v.user_id
              ORDER BY v.confirmed_at DESC NULLS LAST, v.id DESC)) AS active
          FROM resume_versions v LEFT JOIN candidate_profiles p ON p.user_id=v.user_id
          WHERE v.id=p.primary_resume_id OR v.confirmed_at IS NOT NULL OR v.source='BUILDER'
             OR EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id=v.user_id
                        AND a.submission->>'resume_version_id'=v.id::text)
        )
        INSERT INTO resume_checkpoints
            (version_id,user_id,number,reason,professional,publication,saved_at)
        SELECT id,user_id,row_number() OVER (PARTITION BY user_id
            ORDER BY (id=active),created_at,id),source,
            CASE WHEN id=active AND career->>'resume_version_id'=id::text
                 THEN career->'professional' END,
            CASE WHEN id=active AND career->>'resume_version_id'=id::text
                 THEN career->'publication' END,created_at
        FROM candidates
    """)


def downgrade() -> None:
    op.drop_table("resume_checkpoints")
