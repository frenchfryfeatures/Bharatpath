"""Routes that upload, write, draw or invite each meet a ceiling (2026-12-24).

They had none. The numbers are held in `test_rate_limit_policies`; here every
route is shown to count against its own limit, and to leave the others alone.
"""

from __future__ import annotations

import uuid
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from app.core import ratelimit
from tests.integration.test_admin_accounts import _invited, _user
from tests.integration.test_admin_console import _staff
from tests.integration.test_candidate_marketplace import _candidate, _employer
from tests.integration.test_college import _college

pytestmark = pytest.mark.integration

MODULES = Path(__file__).resolve().parents[2] / "app" / "modules"
API = "/api/v1"
RESUME = f"{API}/candidate/resume"
#: Nothing has this id. The limit answers before anything is looked up.
ANY = uuid.uuid4()


def _allow(monkeypatch: pytest.MonkeyPatch, name: str, limit: int) -> None:
    policy = replace(ratelimit.STATIC_POLICIES[name], limit=limit)
    monkeypatch.setitem(ratelimit.STATIC_POLICIES, name, policy)  # type: ignore[arg-type]


async def _answers(client: Any, who: dict[str, Any], *calls: tuple[str, str, Any]) -> list[Any]:
    responses = [
        await client.request(method, path, json=body, headers=who["headers"])
        for method, path, body in calls
    ]
    return [(r.status_code, r.json().get("code")) for r in responses]


REFUSED = (429, "rate_limited")


async def test_every_link_to_upload_a_file_counts(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Eight places sign such a link. A ninth needs its own line below.
    signed = sum(p.read_text("utf-8").count(".presign_put(") for p in MODULES.rglob("*.py"))
    assert signed == 8

    candidate = await _candidate(mint_token, scored=False)
    candidate["headers"]["X-Interview-Device"] = str(uuid.uuid4())
    owner = await _employer(client, mint_token)
    college = await _college(client, mint_token)
    staff = await _staff(mint_token)

    _allow(monkeypatch, "uploads.link", 0)
    answers = await _answers(
        client,
        candidate,
        ("POST", f"{RESUME}/uploads", None),
        ("POST", f"{API}/profile/photo/upload", None),
        ("POST", f"{API}/candidate/interview/device-checks/upload", None),
        ("POST", f"{API}/candidate/interview/sessions/{ANY}/answers/0/upload", None),
        (
            "POST",
            f"{API}/candidate/interview/sessions/{ANY}/answers/0/photos/upload",
            {"sizes": [50_000]},
        ),
        ("POST", f"{API}/candidate/ai-interviews/{ANY}/questions/0/upload", None),
    )
    answers += await _answers(
        client,
        owner,
        ("POST", f"{API}/employer/kyb/documents", {"doc_type": "PAN_CARD"}),
        ("POST", f"{API}/employer/organisation/logo/upload", None),
    )
    answers += await _answers(
        client, college, ("POST", f"{API}/college/organisation/logo/upload", None)
    )
    answers += await _answers(
        client, staff, ("POST", f"{API}/admin/course-lessons/{ANY}/upload", None)
    )
    assert answers == [REFUSED] * 10


async def test_a_question_in_an_employers_interview_counts_with_the_practice_ones(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Both are written by the model, and asking again after a failure pays again.
    _allow(monkeypatch, "interview.question", 0)
    me = await _candidate(mint_token, scored=False)
    path = f"{API}/candidate/ai-interviews/{ANY}/next-question"
    assert await _answers(client, me, ("POST", path, None)) == [REFUSED]


async def test_typing_a_resume_never_uses_up_the_reading_of_one(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    me = await _candidate(mint_token, scored=False)
    typed = {"full_name": "Asha Nair", "skills": ["Excel"]}
    manual, document = f"{RESUME}/manual", f"{RESUME}/document"

    _allow(monkeypatch, "resume.read", 0)
    _allow(monkeypatch, "resume.write", 2)
    written = await _answers(client, me, ("POST", manual, typed), ("POST", document, typed))
    assert written == [(201, None)] * 2
    # The two ways to write one share a limit, and a reading has its own.
    pasted = {"text": f"Store manager, Pune {uuid.uuid4().hex}. " * 5}
    more = await _answers(
        client,
        me,
        ("POST", manual, typed),
        ("POST", document, typed),
        ("POST", f"{RESUME}/text", pasted),
    )
    assert more == [REFUSED] * 3


async def test_filling_the_profile_from_a_cv_counts_as_a_reading(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    me = await _candidate(mint_token, scored=False)
    path = f"{API}/candidate/profile/prefill/{ANY}"
    assert (await _answers(client, me, ("POST", path, None)))[0][0] == 404
    _allow(monkeypatch, "resume.read", 1)
    assert await _answers(client, me, ("POST", path, None)) == [REFUSED]


async def test_drawing_a_saved_cv_has_its_own_ceiling(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    me = await _candidate(mint_token, scored=False)
    _allow(monkeypatch, "resume.render", 0)
    drawn = await _answers(
        client,
        me,
        ("GET", f"{RESUME}/versions/{ANY}/preview", None),
        ("GET", f"{RESUME}/versions/{ANY}/render?format=png", None),
        ("GET", f"{RESUME}/history/{ANY}/preview", None),
    )
    assert drawn == [REFUSED] * 3
    # Reading what is saved draws nothing, and is never held up by this.
    read = await _answers(
        client,
        me,
        ("GET", f"{RESUME}/versions/{ANY}", None),
        ("GET", f"{RESUME}/versions/{ANY}/document", None),
    )
    assert read == [(404, "resume_version_not_found")] * 2


async def test_comparing_two_saved_cvs_has_its_own_ceiling(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Two long texts made of the same few words keep the processor busy for
    seconds, and nothing counted how often somebody asked."""
    me = await _candidate(mint_token, scored=False)
    path = f"{RESUME}/history/{ANY}/compare?current_id={ANY}"
    _allow(monkeypatch, "resume.compare", 1)
    answers = await _answers(client, me, ("GET", path, None), ("GET", path, None))
    assert answers[0] != REFUSED and answers[1] == REFUSED


async def test_a_mock_interview_has_one_ceiling_for_all_its_questions(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Starting one and asking for the next question are both paid for."""
    me = await _candidate(mint_token)
    interview = f"{API}/candidate/interview/sessions"
    start, following = ("POST", interview, None), ("POST", f"{interview}/{ANY}/next-question", None)
    _allow(monkeypatch, "interview.question", 2)
    assert [code for _, code in await _answers(client, me, start, following)] == [
        "interview_device_check_required",
        "interview_session_not_found",
    ]
    assert await _answers(client, me, start, following) == [REFUSED] * 2
    # Reading what was asked and answered pays for nothing.
    assert (await client.get(interview, headers=me["headers"])).status_code == 200


@pytest.mark.parametrize("kind", ["employer", "college"])
async def test_an_organisation_can_only_add_so_many_people_an_hour(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch, kind: str
) -> None:
    """Each one is an email to somebody who may never have asked for it."""
    make, role = (
        (_employer, "EMPLOYER_VIEWER") if kind == "employer" else (_college, "COLLEGE_STAFF")
    )
    ours, theirs = await make(client, mint_token), await make(client, mint_token)
    _allow(monkeypatch, "team.invite", 1)
    first, second, elsewhere = (f"{uuid.uuid4().hex[:12]}@example.test" for _ in range(3))

    def adding(email: str) -> tuple[str, str, Any]:
        return "POST", f"{API}/{kind}/team", {"email": email, "role": role}

    assert (await _answers(client, ours, adding(first)))[0][0] == 201
    assert await _answers(client, ours, adding(second)) == [REFUSED]
    assert await _user(second) is None and not _invited("BUSINESS", second)
    # Another organisation has its own allowance.
    assert (await _answers(client, theirs, adding(elsewhere)))[0][0] == 201
