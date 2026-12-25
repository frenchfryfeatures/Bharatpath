"""Combine personal referrals and interviews without replacing either erasure rule.

Both branches replace erase_candidate and the grantable permission constraint.
Install their union regardless of which branch the database ran first.
"""

import importlib.util
from pathlib import Path
from types import ModuleType

from alembic import op

revision = "0056_merge_referrals_interviews"
down_revision = ("0052_referrals", "0055_interview_language")
branch_labels = None
depends_on = None


def _interviews() -> ModuleType:
    path = Path(__file__).with_name("0054_ai_interviews.py")
    spec = importlib.util.spec_from_file_location("_bp_0054_interviews", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def grantable() -> tuple[str, ...]:
    return (*_interviews().grantable(), "referrals.configure")


def upgrade() -> None:
    interviews = _interviews()
    invites = interviews._load("0052_referrals")
    op.execute(invites.erase_with_referrals(interviews.erase_with_ai_interviews()))
    interviews._staff_permission((interviews.NEW_PERMISSION, "referrals.configure"))


def downgrade() -> None:
    # Removing the merge node leaves both parents applied and both rules needed.
    pass
