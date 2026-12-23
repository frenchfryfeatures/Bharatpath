"""What the database holds about interest in a course (2026-12-22): who looked at
one, and which reminders we claimed to send.

`course_nudges` is the claim: a row is inserted before the message is written,
and its unique key is what makes two sweeps at once send one reminder.
`course_views` holds two dates and never a count of opens, like the streak's
days.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.modules.privacy import repository
from app.modules.privacy.domain import EXPORT_SECTIONS, RETENTION_POLICY_VERSION
from tests.conftest import sessions
from tests.integration.test_assessment_schema import APP_URL, _refused, _run, _user

pytestmark = pytest.mark.integration

ANCHOR = datetime(2026, 12, 1, 6, 30, 0, 123456, tzinfo=UTC)
_NUDGE = (
    "INSERT INTO course_nudges (id, user_id, course_code, kind, anchor_at, sequence, "
    "rules_version) VALUES (gen_random_uuid(), :u, :c, :k, :a, :n, 1)"
)
_VIEW = "INSERT INTO course_views (user_id, course_code) VALUES (:u, :c)"


def _claim(user_id: uuid.UUID, **changes: Any) -> dict[str, Any]:
    return {
        "u": str(user_id),
        "c": "TEST_COURSE",
        "k": "COURSE_CONTINUE",
        "a": ANCHOR,
        "n": 1,
    } | changes


async def test_a_nudge_claim_is_unique_per_episode_and_sequence() -> None:
    user_id = await _user()
    await _run(_NUDGE, APP_URL, **_claim(user_id))
    await _refused(_NUDGE, "uq_course_nudges_claim", APP_URL, **_claim(user_id))
    for changes in (
        {"n": 2},
        {"a": ANCHOR + timedelta(microseconds=1)},
        {"k": "COURSE_VIEWED"},
        {"c": "TEST_COURSE_2"},
    ):
        await _run(_NUDGE, APP_URL, **_claim(user_id, **changes))
    await _run(_NUDGE, APP_URL, **_claim(await _user()))


async def test_sequence_and_kind_are_checked() -> None:
    user_id = await _user()
    await _refused(_NUDGE, "ck_course_nudges_sequence", **_claim(user_id, n=0))
    await _refused(_NUDGE, "ck_course_nudges_kind", **_claim(user_id, k="COURSE_SOMETHING"))


async def test_the_app_role_cannot_delete_views_or_nudges() -> None:
    """Records. Only an erasure removes them, and it does not run as this role."""
    user_id = await _user()
    await _run(_NUDGE, APP_URL, **_claim(user_id))
    await _run(_VIEW, APP_URL, u=str(user_id), c="TEST_COURSE")
    await _run(
        "UPDATE course_views SET last_viewed_at = now() WHERE user_id = :u",
        APP_URL,
        u=str(user_id),
    )
    for sql in (
        "DELETE FROM course_views WHERE user_id = :u",
        "DELETE FROM course_nudges WHERE user_id = :u",
        "UPDATE course_nudges SET sequence = 9 WHERE user_id = :u",
    ):
        await _refused(sql, "permission denied", APP_URL, u=str(user_id))


async def test_a_view_cannot_end_before_it_began() -> None:
    await _refused(
        "INSERT INTO course_views (user_id, course_code, first_viewed_at, last_viewed_at) "
        "VALUES (:u, 'TEST_COURSE', now(), now() - interval '1 day')",
        "ck_course_views_order",
        u=str(await _user()),
    )


async def test_erasing_a_candidate_removes_their_views_and_nudges() -> None:
    me, other = await _user(), await _user()
    for user_id in (me, other):
        await _run(_NUDGE, **_claim(user_id))
        await _run(_NUDGE, **_claim(user_id, n=2))
        await _run(_VIEW, u=str(user_id), c="TEST_COURSE")

    manifest = await _run(
        "SELECT erase_candidate(:u, :p)", APP_URL, u=str(me), p=RETENTION_POLICY_VERSION
    )

    async def left(user_id: uuid.UUID) -> tuple[int, int]:
        where = "WHERE user_id = :u"
        return (
            await _run(f"SELECT count(*) FROM course_views {where}", u=str(user_id)),
            await _run(f"SELECT count(*) FROM course_nudges {where}", u=str(user_id)),
        )

    assert await left(me) == (0, 0)
    assert await left(other) == (1, 2)
    assert (manifest["course_views"], manifest["course_nudges"]) == (1, 2)
    # A rebuilt function that forgot an earlier table would keep a person's data.
    for earlier in ("course_assessment_attempts", "job_exposures", "course_lesson_progress"):
        assert earlier in manifest, f"{earlier} dropped out of the erasure"


async def test_the_export_has_dates_not_counts() -> None:
    assert "course_interest" in EXPORT_SECTIONS
    user_id = await _user()
    await _run(_VIEW, u=str(user_id), c="TEST_COURSE")
    async with sessions(APP_URL)() as session:
        rows = await repository.export_section(session, section="course_interest", user_id=user_id)
        nobody = await repository.export_section(
            session, section="course_interest", user_id=await _user()
        )
    assert [set(row) for row in rows] == [{"course_code", "first_viewed_at", "last_viewed_at"}]
    assert rows[0]["course_code"] == "TEST_COURSE"
    assert nobody == []


async def test_a_notification_can_name_what_it_opens() -> None:
    """A reminder has no event behind it to take an id from."""
    user_id, course_id = await _user(), uuid.uuid4()
    await _run(
        "INSERT INTO notifications (id, user_id, template_code, channel, category, locale, "
        "templates_version, body, state, dedupe_key, target_id) VALUES (gen_random_uuid(), :u, "
        "'IN_APP_COURSE_VIEWED', 'IN_APP', 'NUDGE', 'en', 'test', 'x', 'DELIVERED', :d, :t)",
        APP_URL,
        u=str(user_id),
        d=f"test:{uuid.uuid4()}",
        t=str(course_id),
    )
    stored = await _run("SELECT target_id FROM notifications WHERE user_id = :u", u=str(user_id))
    assert stored == course_id
