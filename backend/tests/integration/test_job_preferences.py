"""The Preferences tab's endpoints (2026-11-23): open to every student, whatever
their profile lacks (2026-12-29), never lost when the onboarding form is saved again, and read by
the job engine."""

from __future__ import annotations

import json
from typing import Any

import pytest
from sqlalchemy import text

from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import API, _candidate, _employer, _job
from tests.integration.test_job_recommendations import _word

pytestmark = pytest.mark.integration

PREFS = f"{API}/candidate/profile/preferences"
DETAILS = f"{API}/candidate/profile/details"
PROFILE_SECTION = f"{API}/candidate/recommended-jobs/matching-profile"


async def _draft(client: Any, who: dict[str, Any], **details: Any) -> None:
    saved = await client.put(
        DETAILS, json={"details": details, "complete": False}, headers=who["headers"]
    )
    assert saved.status_code == 200, saved.text


async def _mark_complete(who: dict[str, Any]) -> None:
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE candidate_profiles SET career = jsonb_set(career, '{completed}', 'true') "
                "WHERE user_id = :u"
            ),
            {"u": str(who["id"])},
        )


async def test_preferences_open_before_the_profile_is_finished(
    client: Any, mint_token: Any
) -> None:
    """The user, 2026-12-29. They used to answer 409 `profile_incomplete`."""
    me = await _candidate(mint_token)
    await _draft(client, me, key_skills=["SQL"], current_city="Pune")
    before = (await client.get(DETAILS, headers=me["headers"])).json()
    body = {"work_modes": ["REMOTE"], "preferred_locations": ["Nagpur"], "preferred_salary": 600000}
    saved = await client.put(PREFS, json=body, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    read = (await client.get(PREFS, headers=me["headers"])).json()
    assert {key: read[key] for key in body} == body

    # Nothing else in the profile moved, and it is as unfinished as it was.
    after = (await client.get(DETAILS, headers=me["headers"])).json()
    assert after["completed"] is False
    wanted = {"preferred_locations": ["Nagpur"], "preferred_salary": 600000}
    assert after["details"] == before["details"] | wanted


async def test_somebody_with_no_profile_yet_can_say_what_they_want(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    saved = await client.put(PREFS, json={"job_types": ["INTERNSHIP"]}, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    assert (await client.get(PREFS, headers=me["headers"])).json()["job_types"] == ["INTERNSHIP"]
    # Filling in the profile later keeps them.
    await _draft(client, me, key_skills=["SQL"])
    assert (await client.get(PREFS, headers=me["headers"])).json()["job_types"] == ["INTERNSHIP"]


async def test_an_app_that_waits_for_the_profile_no_longer_does(
    client: Any, mint_token: Any
) -> None:
    """Installed apps and the website draw "Finish your profile first" on false."""
    me = await _candidate(mint_token)
    assert (await client.get(PREFS, headers=me["headers"])).json()["profile_completed"] is True


async def test_preferences_save_and_survive_an_onboarding_save(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    await _draft(client, me, key_skills=["SQL"], preferred_locations=["Pune"])
    await _mark_complete(me)

    body = {
        "preferred_roles": ["Data Analyst"],
        "preferred_industries": ["Banking"],
        "work_modes": ["REMOTE", "HYBRID"],
        "job_types": ["FULL_TIME"],
        "open_to_relocation": True,
        "preferred_locations": ["Pune", "Nagpur"],
        "preferred_salary": 600000,
        "preferred_salary_currency": "INR",
    }
    saved = await client.put(PREFS, json=body, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    assert {k: saved.json()[k] for k in body} == body

    # Locations and salary live in the details: one copy, not two.
    details = (await client.get(DETAILS, headers=me["headers"])).json()
    assert details["details"]["preferred_locations"] == ["Pune", "Nagpur"]
    assert details["completed"] is True

    # Saving the onboarding form rebuilds the stored document; the block stays.
    await _draft(client, me, key_skills=["SQL", "Excel"], preferred_locations=["Pune", "Nagpur"])
    again = (await client.get(PREFS, headers=me["headers"])).json()
    assert again["work_modes"] == ["REMOTE", "HYBRID"]
    assert again["preferred_roles"] == ["Data Analyst"]


async def test_the_options_list_every_choice(client: Any, mint_token: Any) -> None:
    me = await _candidate(mint_token)
    options = await client.get(f"{PREFS}/options", headers=me["headers"])
    assert options.status_code == 200, options.text
    body = options.json()
    assert [o["value"] for o in body["work_modes"]] == ["ONSITE", "HYBRID", "REMOTE", "FIELD"]
    assert "INTERNSHIP" in [o["value"] for o in body["job_types"]]
    assert set(body) == {"work_modes", "job_types", "industries", "roles", "salary_currencies"}


async def test_a_chosen_work_mode_moves_the_ranking(client: Any, mint_token: Any) -> None:
    skill = _word()
    employer = await _employer(client, mint_token)
    onsite = await _job(
        client,
        employer,
        title=f"{_word()} {_word()}",
        skills=[skill],
        work_mode="ONSITE",
        location="Pune",
    )
    remote = await _job(
        client,
        employer,
        title=f"{_word()} {_word()}",
        skills=[skill],
        work_mode="REMOTE",
        location="Pune",
    )
    me = await _candidate(mint_token)
    await _draft(client, me, key_skills=[skill])
    await _mark_complete(me)

    async def order() -> list[str]:
        section = await client.get(PROFILE_SECTION, params={"limit": 50}, headers=me["headers"])
        assert section.status_code == 200, section.text
        ours = {onsite["id"], remote["id"]}
        return [item["id"] for item in section.json()["items"] if item["id"] in ours]

    saved = await client.put(PREFS, json={"work_modes": ["ONSITE"]}, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    assert (await order())[0] == onsite["id"]
    reasons = json.dumps(
        (await client.get(PROFILE_SECTION, params={"limit": 50}, headers=me["headers"])).json()
    )
    assert "WORK_MODE_MATCH" in reasons


async def test_consolidated_preferences_and_job_feeds(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    skill = _word()
    jobs = [
        await _job(
            client,
            employer,
            skills=[skill],
            title=f"{skill} Engineer",
            details={"requirements": {"shift": shift, "travel": "NONE"}},
        )
        for shift in ("DAY", "NIGHT")
    ]
    me = await _candidate(mint_token)
    headers = me["headers"]
    await _draft(client, me, key_skills=[skill], preferred_locations=["Pune"], team_size_managed=4)
    await _mark_complete(me)
    new = {
        "shifts": ["DAY"],
        "travel": "OCCASIONAL",
        "relocation": "WITHIN_STATE",
        "available_from": "2027-03-01",
    }
    saved = await client.put(PREFS, json=new, headers=headers)
    assert saved.status_code == 200, saved.text
    legacy = await client.put(PREFS, json={"open_to_relocation": False}, headers=headers)
    assert {key: legacy.json()[key] for key in new} == new
    assert legacy.json()["preferred_locations"] == ["Pune"]
    kept = await client.get(DETAILS, headers=headers)
    assert kept.json()["details"]["team_size_managed"] == 4
    for shift, best in zip(("DAY", "NIGHT"), jobs, strict=True):
        await client.put(PREFS, json={"shifts": [shift]}, headers=headers)
        for url in (PROFILE_SECTION, f"{API}/candidate/jobs"):
            result = await client.get(url, headers=headers, params={"limit": 50})
            assert result.status_code == 200, result.text
            ours = [row for row in result.json()["items"] if row["id"] in {j["id"] for j in jobs}]
            assert len(ours) == 2, url
            assert ours[0]["id"] == best["id"], url


async def test_import_only_submitted_answers_and_preserve_profile_choices() -> None:
    import runpy
    from pathlib import Path

    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy.engine import Connection

    def migrate(conn: Connection) -> None:
        migration = Path(__file__).parents[2] / "alembic/versions/0040_consolidate_preferences.py"
        with Operations.context(MigrationContext.configure(conn)):
            runpy.run_path(str(migration))["upgrade"]()

    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "CREATE TEMP TABLE candidate_profiles("
                "user_id int primary key, career jsonb, updated_at timestamptz) ON COMMIT DROP"
            )
        )
        await session.execute(
            text(
                "CREATE TEMP TABLE questionnaire_responses("
                "user_id int, answers jsonb, submitted_at timestamptz, updated_at timestamptz) "
                "ON COMMIT DROP"
            )
        )
        await session.execute(
            text(
                "INSERT INTO candidate_profiles VALUES "
                """(1,'{"preferences":{"open_to_relocation": false},"""
                """"details":{"notice_period":"","preferred_locations":["Pune"]}}',"""
                "'2025-01-01'), "
                """(4,'{"details":{"preferred_locations":[]}}','2026-01-01')"""
            )
        )
        answers = {
            "RELOCATION": "YES",
            "NOTICE_PERIOD": "WITHIN_15_DAYS",
            "PREFERRED_LOCATIONS": ["Mumbai"],
            "SHIFT_WILLINGNESS": ["DAY"],
            "LANGUAGES_SPOKEN": ["HINDI"],
            "DRIVING_LICENCE": "YES",
            "ACCESSIBILITY": "private",
        }
        await session.execute(
            text(
                "INSERT INTO questionnaire_responses "
                "SELECT i,cast(:a as jsonb),case when i!=3 then now() end,'2025-06-01' "
                "from generate_series(1,4) i"
            ),
            {"a": json.dumps(answers)},
        )
        await (await session.connection()).run_sync(migrate)
        rows = dict(
            (await session.execute(text("SELECT user_id,career FROM candidate_profiles"))).all()
        )
        assert set(rows) == {1, 2, 4}
        assert rows[1]["details"] == {"notice_period": "15_DAYS", "preferred_locations": ["Pune"]}
        assert rows[1]["preferences"] == {"open_to_relocation": False, "shifts": ["DAY"]}
        assert rows[2]["work_profile"] == {"languages_spoken": ["Hindi"]}
        assert rows[2]["preferences"]["relocation"] == "YES"
        assert rows[4]["details"]["preferred_locations"] == []
        assert "private" not in json.dumps(rows)


async def test_the_team_size_moves_into_the_profile_and_back() -> None:
    """0060: the number joins the Employment answers, one already there wins,
    and the languages somebody typed stay where they were."""
    import runpy
    from pathlib import Path

    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy.engine import Connection

    path = Path(__file__).parents[2] / "alembic/versions/0060_team_size_in_employment.py"

    def run(step: str) -> Any:
        def migrate(conn: Connection) -> None:
            with Operations.context(MigrationContext.configure(conn)):
                runpy.run_path(str(path))[step]()

        return migrate

    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "CREATE TEMP TABLE candidate_profiles("
                "user_id int primary key, career jsonb, updated_at timestamptz) ON COMMIT DROP"
            )
        )
        before = {
            1: {"details": {"phone": "x"}, "work_profile": {"team_size_managed": 7}},
            2: {
                "details": {"team_size_managed": 3},
                "work_profile": {"team_size_managed": 7, "languages_spoken": ["Hindi"]},
            },
            3: {"work_profile": {"team_size_managed": 0, "languages_written": ["English"]}},
            4: {"details": {}, "work_profile": {"team_size_managed": None}},
            5: {"details": {"phone": "x"}, "work_profile": {}},
            6: {"details": {"phone": "x"}},
            # The profile would refuse to open with this in it.
            7: {"details": {"phone": "x"}, "work_profile": {"team_size_managed": 5_000_000}},
        }
        for user_id, career in before.items():
            await session.execute(
                text("INSERT INTO candidate_profiles VALUES (:u, cast(:c as jsonb), '2026-01-01')"),
                {"u": user_id, "c": json.dumps(career)},
            )

        async def rows() -> dict[int, Any]:
            found = await session.execute(text("SELECT user_id, career FROM candidate_profiles"))
            return {row.user_id: row.career for row in found}

        await (await session.connection()).run_sync(run("upgrade"))
        assert await rows() == {
            1: {"details": {"phone": "x", "team_size_managed": 7}},
            2: {
                "details": {"team_size_managed": 3},
                "work_profile": {"languages_spoken": ["Hindi"]},
            },
            3: {
                "details": {"team_size_managed": 0},
                "work_profile": {"languages_written": ["English"]},
            },
            4: {"details": {}},
            5: {"details": {"phone": "x"}},
            6: {"details": {"phone": "x"}},
            7: {"details": {"phone": "x"}},
        }
        await (await session.connection()).run_sync(run("downgrade"))
        after = await rows()
        assert after[1] == before[1]
        assert after[2]["work_profile"] == {"team_size_managed": 3, "languages_spoken": ["Hindi"]}
        assert after[6] == before[6]
