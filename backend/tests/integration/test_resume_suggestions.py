"""Points and resume lines for a typed resume (A8, 2026-12-28). They help, and
nothing about them can stop or change what the student is doing."""

import json
from typing import Any

import pytest
from pydantic import SecretStr

from app.core import db, ratelimit
from app.core.openai_responses import OpenAIUnavailableError
from app.modules.resume import points as resume_points
from app.modules.resume import polish as resume_polish
from app.settings import get_settings
from tests.integration.test_draft_source import _open
from tests.integration.test_resume_builder import BUILDER, DRAFT, _fill, _onboarded, _read_version
from tests.integration.test_resume_builder import s3 as s3

pytestmark = pytest.mark.integration

POINT = {"section": "experience", "entry": 0, "advice": "Say what changed after your work."}
WORK = {"job_title": "Cashier", "company": "Reliance", "description": "billing for 40 people daily"}
MAP = {"name": "Campus map", "description": "made a map of the campus with friends"}


class Model:
    """Stands in for the AI and remembers what it was sent."""

    def __init__(self) -> None:
        self.answer: Any = {}
        self.asked: list[dict[str, Any]] = []
        self.held: list[int] = []
        self.meanwhile: Any = None

    async def __call__(self, **request: Any) -> Any:
        self.held.append(db.get_engine().pool.checkedout())  # type: ignore[attr-defined]
        self.asked.append(request)
        if self.meanwhile:
            await self.meanwhile()
        if isinstance(self.answer, Exception):
            raise self.answer
        content = [{"type": "output_text", "text": json.dumps(self.answer)}]
        return {
            "model": "test",
            "status": "completed",
            "output": [{"type": "message", "content": content}],
        }


@pytest.fixture
def model(monkeypatch: pytest.MonkeyPatch) -> Model:
    fake = Model()
    settings = get_settings().model_copy(
        update={
            "resume_structuring_enabled": True,
            "resume_structuring_model_id": "test",
            "openai_api_key": SecretStr("not-a-key"),
        }
    )
    monkeypatch.setattr(resume_points, "get_settings", lambda: settings)
    monkeypatch.setattr(resume_points, "create_json_response", fake)
    monkeypatch.setattr(resume_polish, "create_json_response", fake)
    return fake


async def _post(client: Any, me: Any, what: str) -> dict[str, Any]:
    response = await client.post(f"{BUILDER}/{what}", headers=me["headers"])
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def _draft(client: Any, me: Any) -> dict[str, Any]:
    body: dict[str, Any] = (await client.get(DRAFT, headers=me["headers"])).json()
    return body


async def test_points_are_asked_for_once_and_again_only_after_an_edit(
    client: Any, mint_token: Any, model: Model
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    saved = await _fill(client, me, experience=[WORK])
    assert saved["points"] == [] and not saved["points_current"]
    model.answer = {"points": [POINT, {**POINT, "advice": "This raises your score."}]}
    for _ in range(2):
        assert await _post(client, me, "points") == {"status": "READY", "points": [POINT]}
    assert len(model.asked) == 1 and model.held == [0]
    sent = model.asked[0]["user_text"]
    assert "Priya" not in sent and me["email"] not in sent and "Reliance" in sent
    draft = await _draft(client, me)
    assert draft["points"] == [POINT] and draft["points_current"]
    # An open editor saves as before: this was no edit.
    assert draft["updated_at"] == saved["updated_at"]
    contacts = {**draft["content"]["contacts"], "phone": "+919876543210"}
    assert (await _fill(client, me, contacts=contacts))["points_current"]
    edited = await _fill(client, me, skills=["Tally"])
    assert edited["points"] == [POINT] and not edited["points_current"]
    await _post(client, me, "points")
    assert len(model.asked) == 2


async def test_an_upload_brings_its_own_points(client: Any, mint_token: Any, model: Model) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    vid = await _read_version(me["id"], document={"experience": [WORK]})
    opened = (await _open(client, me, vid)).json()["draft"]
    assert opened["points"] == [] and not opened["points_current"]
    from tests.integration.test_onboarding_approval_cases import _sql

    await _sql(
        "UPDATE resume_versions SET parsed = jsonb_set(parsed, '{structured_resume,points}',"
        " CAST(:p AS jsonb)) WHERE id=:v",
        p=json.dumps([POINT]),
        v=vid,
    )
    opened = (await _open(client, me, vid, replace=True)).json()["draft"]
    assert opened["points"] == [POINT] and opened["points_current"]
    assert (await _post(client, me, "points"))["points"] == [POINT] and not model.asked


async def test_points_about_words_changed_meanwhile_are_not_kept(
    client: Any, mint_token: Any, model: Model
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, experience=[WORK])
    model.answer = {"points": [POINT]}

    async def edit() -> None:
        model.meanwhile = None
        await _fill(client, me, experience=[{**WORK, "company": "D-Mart"}])

    model.meanwhile = edit
    assert (await _post(client, me, "points"))["status"] == "READY"
    draft = await _draft(client, me)
    assert draft["points"] == [] and draft["content"]["experience"][0]["company"] == "D-Mart"


@pytest.mark.parametrize("what", ["points", "polish"])
@pytest.mark.parametrize("trouble", ["down", "nonsense", "limit", "not set up"])
async def test_trouble_is_an_answer_and_never_an_error(
    client: Any, mint_token: Any, model: Model, monkeypatch: Any, what: str, trouble: str
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    before = await _fill(client, me, experience=[WORK])
    model.answer = "nonsense" if trouble == "nonsense" else OpenAIUnavailableError("timeout")
    if trouble == "limit":
        policy = ratelimit.policies()[f"resume.{what}"]
        for _ in range(policy.limit):
            await ratelimit.enforce(f"resume.{what}", subject=str(me["id"]))
    if trouble == "not set up":
        monkeypatch.setattr(resume_points, "get_settings", get_settings)
    answer = await _post(client, me, what)
    asked = trouble in ("down", "nonsense")
    assert len(model.asked) == int(asked)
    assert answer["status"] == "UNAVAILABLE"
    assert (await _draft(client, me))["updated_at"] == before["updated_at"]


async def test_points_that_were_all_dropped_can_be_asked_for_again(
    client: Any, mint_token: Any, model: Model
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, experience=[WORK])
    model.answer = {"points": [{**POINT, "advice": "This raises your score."}]}
    assert await _post(client, me, "points") == {"status": "UNAVAILABLE", "points": []}
    model.answer = {"points": [POINT]}
    assert await _post(client, me, "points") == {"status": "READY", "points": [POINT]}


async def test_nothing_to_say_about_an_empty_resume(
    client: Any, mint_token: Any, model: Model
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    assert (await _post(client, me, "points"))["status"] == "UNAVAILABLE"
    empty = {"status": "READY", "entries": [], "skills": []}
    assert await _post(client, me, "polish") == empty
    await _fill(client, me)
    assert (await _post(client, me, "points"))["status"] == "UNAVAILABLE"
    assert await _post(client, me, "polish") == empty
    assert not model.asked


async def test_lines_come_back_beside_their_own_words_while_they_type_on(
    client: Any, mint_token: Any, model: Model
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, experience=[WORK], projects=[MAP], skills=["Excel"])
    job = {"section": "experience", "entry": 0, "lines": ["Handled billing for 40 people a day."]}
    project = {"section": "projects", "entry": 0, "lines": ["Mapped the campus for 900 people."]}
    ghost = {"section": "projects", "entry": 7, "lines": ["Made something else."]}
    model.answer = {"entries": [job, project, ghost], "skills": ["Billing", "excel"]}

    async def next_screen() -> None:
        model.meanwhile = None
        await _fill(client, me, education=[{"institution": "Fergusson College"}])

    model.meanwhile = next_screen
    answer = await _post(client, me, "polish")
    kept = {"section": "experience", "own": WORK["description"], "polished": job["lines"]}
    # The project line held a number they never wrote, so their words stay.
    assert answer == {"status": "READY", "entries": [kept], "skills": ["Billing"]}
    assert model.held == [0]
    assert "Priya" not in model.asked[0]["user_text"]
    draft = await _draft(client, me)
    assert draft["own_words"] == [kept]
    assert draft["content"]["experience"][0]["description"] == WORK["description"]
    assert draft["content"]["education"][0]["institution"] == "Fergusson College"
    # The screen puts the lines in. They are not polished a second time.
    lines = {**WORK, "description": "", "highlights": job["lines"]}
    accepted = await _fill(client, me, experience=[lines])
    assert accepted["own_words"] == [kept]
    model.answer = {
        "entries": [{**project, "lines": ["Mapped the campus with friends."]}],
        "skills": [],
    }
    again = await _post(client, me, "polish")
    assert [entry["section"] for entry in again["entries"]] == ["projects"]
    await _fill(client, me, projects=[{**MAP, "description": "Mapped the campus with friends."}])
    assert await _post(client, me, "polish") == {"status": "READY", "entries": [], "skills": []}
    assert len(model.asked) == 2 and len((await _draft(client, me))["own_words"]) == 2


async def test_saving_the_resume_never_asks_the_ai(
    client: Any, mint_token: Any, model: Model, s3: Any
) -> None:
    from tests.integration.test_onboarding_approval import _approve

    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, experience=[WORK])
    assert (await _approve(client, me)).status_code == 200
    assert not model.asked
