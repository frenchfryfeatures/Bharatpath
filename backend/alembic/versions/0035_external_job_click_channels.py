"""Keep apply click counts by portal surface."""

import sqlalchemy as sa
from alembic import op

revision = "0035_external_click_channels"
down_revision = "0034_external_jobs"
branch_labels = None
depends_on = None

TABLE = "external_job_clicks"


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if any(column["name"] == "surface" for column in inspector.get_columns(TABLE)):
        return
    op.add_column(
        TABLE, sa.Column("surface", sa.String(16), nullable=False, server_default="unspecified")
    )
    op.drop_constraint("external_job_clicks_pkey", TABLE, type_="primary")
    op.create_primary_key("external_job_clicks_pkey", TABLE, ["job_id", "day", "surface"])
    op.alter_column(TABLE, "surface", server_default=None)


def downgrade() -> None:
    op.execute(
        "CREATE TEMP TABLE merged_external_clicks ON COMMIT DROP AS "
        "SELECT job_id, day, sum(clicks) AS clicks FROM external_job_clicks GROUP BY job_id, day"
    )
    op.execute("DELETE FROM external_job_clicks")
    op.drop_constraint("external_job_clicks_pkey", TABLE, type_="primary")
    op.drop_column(TABLE, "surface")
    op.create_primary_key("external_job_clicks_pkey", TABLE, ["job_id", "day"])
    op.execute(
        "INSERT INTO external_job_clicks (job_id, day, clicks) "
        "SELECT job_id, day, clicks FROM merged_external_clicks"
    )
