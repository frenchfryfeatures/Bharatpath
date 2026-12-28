"""A college is given the phone the student typed at sign-up (2026-12-29).

`college_student_details` returned the account's phone. Most students sign in
by email and have none there, so the page said "Not provided" beside a resume
that carried the number. It now reads the profile's first and the account's
otherwise, as the reveal does.

The consent words already say it: the details given at sign-up, "including your
phone number". Nothing else about the function changes, so it is patched where
it stands and its grants stay.
"""

from alembic import op
from sqlalchemy import text

revision = "0064_college_profile_phone"
down_revision = "0063_college_current_resume"
branch_labels = None
depends_on = None

_ACCOUNT = "u.email, u.phone, p.city"
_PROFILE_FIRST = (
    "u.email, COALESCE(NULLIF(p.career->'details'->>'phone', ''), u.phone), p.city"
)


def _swap(old: str, new: str) -> None:
    bind = op.get_bind()
    body = bind.scalar(
        text("SELECT pg_get_functiondef('college_student_details(uuid)'::regprocedure)")
    )
    if body.count(old) != 1:
        raise RuntimeError("college_student_details is not the function 0063 left")
    bind.exec_driver_sql(body.replace(old, new))


def upgrade() -> None:
    _swap(_ACCOUNT, _PROFILE_FIRST)


def downgrade() -> None:
    _swap(_PROFILE_FIRST, _ACCOUNT)
