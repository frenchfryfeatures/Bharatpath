"""Store every email address in lower case, and index it that way.

Sign-ups kept the capitals a person typed, while invitations were stored in
lower case, so one address could be two accounts. New rows are lowered as they
are written; this does the same for the rows already there.

A pair that differs only in case is left as it is: which of the two accounts is
the person's is for a person to decide. So the queries compare `lower(email)`,
and the index for that is not unique.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0038_lower_case_emails"
down_revision = "0037_editable_built_in_roles"
branch_labels = None
depends_on = None

LOWER_CASE_EMAILS = """
UPDATE users SET email = lower(email)
 WHERE email <> lower(email)
   AND NOT EXISTS (
       SELECT 1 FROM users AS other
        WHERE other.id <> users.id AND lower(other.email) = lower(users.email)
   )
"""


def upgrade() -> None:
    op.execute(LOWER_CASE_EMAILS)
    # The baseline builds it from the model on a fresh database.
    op.create_index("ix_users_email_lower", "users", [sa.text("lower(email)")], if_not_exists=True)


def downgrade() -> None:
    """The capitals are not recorded anywhere, so only the index goes."""
    op.drop_index("ix_users_email_lower", table_name="users", if_exists=True)
