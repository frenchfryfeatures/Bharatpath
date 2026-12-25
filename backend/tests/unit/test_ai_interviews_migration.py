"""Migration 0054 froze the rules it enforces. While it is the newest word on
them, it must say what `ai_interviews.domain` says."""

from __future__ import annotations

import importlib.util
import re
from pathlib import Path
from types import ModuleType

from app.core.staff_permissions import GRANTABLE
from app.modules.ai_interviews import domain
from app.modules.ai_interviews.models import AiInterviewAnswer
from app.modules.applications.domain import TERMINAL_STAGES
from app.modules.billing.domain import ONE_OFF_PURPOSES, PURPOSES

ROOT = Path(__file__).resolve().parents[2]


def _migration() -> ModuleType:
    path = ROOT / "alembic" / "versions" / "0054_ai_interviews.py"
    spec = importlib.util.spec_from_file_location("_bp_0054", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_database_enforces_the_rules_the_code_states() -> None:
    frozen = _migration()
    assert set(frozen.TRANSITIONS) == set(domain.TRANSITIONS)
    assert set(frozen.INVITABLE_STAGES) == set(domain.INVITABLE_STAGES)
    for name in (
        "QUESTIONS",
        "MAX_PRIORITY",
        "FINISH_HOURS",
        "KEEP_AFTER_DECISION_DAYS",
        "KEEP_AT_MOST_DAYS",
    ):
        assert getattr(frozen, name) == getattr(domain, name), name
    assert set(re.findall(r"'([A-Z]+)'", frozen._TERMINAL)) == set(TERMINAL_STAGES)


def test_a_database_built_either_way_has_the_same_room_for_an_answer() -> None:
    """A fresh database takes the check from the model and an older one from
    0054. It is a ceiling above the limit, so changing the limit needs no
    migration."""
    source = (ROOT / "alembic" / "versions" / "0054_ai_interviews.py").read_text(encoding="utf-8")
    frozen = re.search(r"duration_ms BETWEEN\s+1 AND (\d+)", source)
    checks = {
        str(c.name): str(getattr(c, "sqltext", "")) for c in AiInterviewAnswer.__table__.constraints
    }
    built = re.search(r"BETWEEN 1 AND (\d+)", checks["ck_ai_interview_answers_duration"])
    assert frozen is not None and built is not None
    assert frozen.group(1) == built.group(1)
    assert int(frozen.group(1)) >= domain.MAX_ANSWER_MS


def test_a_payment_may_be_for_an_ai_interview_package() -> None:
    frozen = _migration()
    assert {*frozen.PURPOSES, frozen.NEW_PURPOSE} == set(PURPOSES)
    assert {*frozen.ONE_OFF_PURPOSES, frozen.NEW_PURPOSE} == set(ONE_OFF_PURPOSES)


def test_a_role_may_still_hold_every_permission_it_could_before() -> None:
    """The rule is written again whole, so a permission added by a revision in
    between would be lost, and the roles that hold it with it."""
    from alembic.script import ScriptDirectory

    combined = ScriptDirectory(str(ROOT / "alembic")).get_revision(
        "0056_merge_referrals_interviews"
    )
    assert combined is not None
    assert set(_migration().grantable()) < set(combined.module.grantable()) == GRANTABLE


def test_the_storage_rule_never_deletes_before_the_promise_does() -> None:
    """The bucket's own expiry is the floor under the clean-up, so it is later
    than the longest a recording is promised to be kept, and not by much."""
    terraform = (ROOT.parent / "infra" / "terraform" / "s3.tf").read_text(encoding="utf-8")
    rule = terraform[terraform.index('"expire-ai-interview-recordings"') :]
    found = re.search(r"expiration \{\s*days = (\d+)", rule)
    assert found is not None
    assert domain.KEEP_AT_MOST_DAYS < int(found[1]) <= domain.KEEP_AT_MOST_DAYS + 7
