"""Every job, internship, project and study, read and saved on the profile
(2026-12-29). Before anything is published they are the draft's lists."""

import json
from typing import Any

import pytest
from sqlalchemy import text

from app.modules.resume_builder import rendering
from tests.conftest import _seed_url, sessions
from tests.integration.test_education_prefill import ROWS, seed
from tests.integration.test_onboarding_approval import _approve, _saved, _upload
from tests.integration.test_onboarding_approval_cases import _confirmed, _sql
from tests.integration.test_resume_builder import BUILDER, DETAILS, DRAFT, _fill, _onboarded
from tests.integration.test_resume_builder import s3 as s3
from tests.integration.test_student_onboarding import STATE
from tests.integration.test_work_and_study_records import (
    BANK,
    MAP,
    PLACEMENT,
    SHOP,
    TITAN,
    TITAN_ANSWERS,
    _built,
)

pytestmark = pytest.mark.integration
CAREER = DETAILS.replace("/details", "/career")
FILE = {"experience": [SHOP], "skills": ["SQL"]}


async def _lists(client: Any, me: Any) -> Any:
    found = await client.get(CAREER, headers=me["headers"])
    assert found.status_code == 200, found.text
    return found.json()


async def _save(client: Any, me: Any, lists: Any, **changes: Any) -> Any:
    keys = ("experience", "projects", "education", "records", "team_size_managed")
    body = {**{key: lists[key] for key in keys}, "expected_revision": lists["revision"], **changes}
    return await client.put(CAREER, json=body, headers=me["headers"])


async def _ok(client: Any, me: Any, lists: Any, **changes: Any) -> Any:
    saved = await _save(client, me, lists, **changes)
    assert saved.status_code == 200, saved.text
    assert saved.json()["revision"] == (await _lists(client, me))["revision"]
    return saved.json()


async def _versions(me: Any) -> int:
    async with sessions(_seed_url())() as session:
        count = await session.scalar(
            text("SELECT count(*) FROM resume_versions WHERE user_id=:u"), {"u": str(me["id"])}
        )
    return int(count or 0)


async def _published(client: Any, mint_token: Any) -> Any:
    me, _ = await _built(client, mint_token)
    assert (await _approve(client, me)).status_code == 200
    return me


async def _with_file(client: Any, mint_token: Any) -> Any:
    me = await _onboarded(client, mint_token, answers=False)
    vid, _ = await _upload(me, FILE)
    approved = await _approve(client, me, resume_version_id=vid)
    assert approved.status_code == 200, approved.text
    return me


def _companies(lists: Any) -> list[str]:
    return [job["company"] for job in lists["experience"]]


async def test_a_second_job_is_added_and_the_first_one_stays(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _published(client, mint_token)
    lists = await _lists(client, me)
    assert lists["resume"] == "BUILT" and len(lists["study_levels"]) == 2
    said = {**lists["records"], "jobs": [TITAN_ANSWERS, *lists["records"]["jobs"]]}
    jobs = [*lists["experience"], TITAN]
    after = await _ok(client, me, lists, experience=jobs, records=said)
    assert _companies(after) == ["Titan", "HDFC Bank", "Reliance", "Zoho"]
    assert [job["annual_salary"] for job in after["records"]["jobs"]] == [990_000, 845_321, 212_345]
    details = after["profile"]["details"]
    assert (details["company_name"], details["annual_salary"]) == ("Titan", 990_000)
    # The working copy in the builder has it too.
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    assert "Titan" in _companies(draft["content"])


async def test_a_change_makes_one_new_unconfirmed_resume_and_no_score(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _published(client, mint_token)
    before, count = await _saved(client, me), await _versions(me)
    after = await _ok(client, me, await _lists(client, me), projects=[MAP, {"name": "Till"}])
    assert await _versions(me) == count + 1
    assert after["profile"]["resume_version_id"] != before["resume_version_id"]
    assert await _confirmed(me["id"]) == []
    # The same again, in another order, makes nothing.
    turned = list(reversed(after["experience"]))
    await _ok(client, me, after, experience=turned)
    assert await _versions(me) == count + 1


async def test_a_salary_alone_makes_no_new_resume_and_can_be_cleared(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _published(client, mint_token)
    count, lists = await _versions(me), await _lists(client, me)
    lists["records"]["jobs"][0]["annual_salary"] = 900_001
    lists = await _ok(client, me, lists)
    assert lists["profile"]["details"]["annual_salary"] == 900_001
    lists["records"]["jobs"][0]["annual_salary"] = None
    lists = await _ok(client, me, lists)
    assert lists["profile"]["details"]["annual_salary"] is None
    assert lists["records"]["jobs"][0]["annual_salary"] is None
    assert await _versions(me) == count


async def test_an_older_profile_opened_and_saved_unchanged_loses_nothing(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _published(client, mint_token)
    await _sql(
        "UPDATE candidate_profiles SET career=career-'records' WHERE user_id=:u", u=str(me["id"])
    )
    before = (await _saved(client, me))["details"]
    lists = await _lists(client, me)
    assert lists["records"]["jobs"][0]["annual_salary"] == 845_321
    after = (await _ok(client, me, lists))["profile"]["details"]
    counted = {"experience_years", "experience_months"}
    assert {k: v for k, v in after.items() if k not in counted} == {
        k: v for k, v in before.items() if k not in counted
    }
    assert after["experience_years"] == before["experience_years"]


async def test_an_uploaded_file_asks_first_and_saves_nothing_until_answered(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _with_file(client, mint_token)
    lists = await _lists(client, me)
    assert lists["resume"] == "FILE"
    asked = await _save(client, me, lists, experience=[TITAN, *lists["experience"]])
    assert asked.status_code == 409 and asked.json()["code"] == "resume_choice_needed"
    assert (await _lists(client, me))["revision"] == lists["revision"]


async def test_after_keeping_the_file_a_builder_save_still_has_the_new_job(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _with_file(client, mint_token)
    before, count = await _saved(client, me), await _versions(me)
    lists = await _lists(client, me)
    jobs = [TITAN, *lists["experience"]]
    after = await _ok(client, me, lists, experience=jobs, resume_choice="KEEP")
    assert after["resume"] == "FILE" and after["profile"]["external_resume_unchanged"]
    assert after["profile"]["resume_version_id"] == before["resume_version_id"]
    assert await _versions(me) == count
    state = (await client.get(STATE, headers=me["headers"])).json()
    assert state["next_step"] == "PAYMENT", "nothing new to check"
    await _fill(client, me, summary="Ready to lead.")
    pushed = await client.post(BUILDER + "/push", headers=me["headers"])
    assert pushed.status_code == 200, pushed.text
    assert _companies(await _lists(client, me)) == ["Titan", "Reliance"]


async def test_an_approved_unpaid_student_who_makes_a_new_resume_still_gets_payment(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _with_file(client, mint_token)
    lists = await _lists(client, me)
    jobs = [TITAN, *lists["experience"]]
    after = await _ok(client, me, lists, experience=jobs, resume_choice="NEW")
    assert after["resume"] == "BUILT" and not after["profile"]["external_resume_unchanged"]
    state = (await client.get(STATE, headers=me["headers"])).json()
    assert (state["next_step"], state["resume_state"]) == ("PAYMENT", "SAVED")


async def test_a_save_from_an_older_copy_is_refused(client: Any, mint_token: Any, s3: Any) -> None:
    me = await _published(client, mint_token)
    lists = await _lists(client, me)
    await _ok(client, me, lists, team_size_managed=4)
    again = await _save(client, me, lists, team_size_managed=5)
    assert again.status_code == 409 and again.json()["code"] == "profile_changed"


async def test_the_renderer_down_saves_nothing(
    client: Any, mint_token: Any, s3: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    me = await _published(client, mint_token)
    lists = await _lists(client, me)

    async def down(*_: Any, **__: Any) -> bytes:
        raise rendering.ResumeRendererUnavailableError()

    monkeypatch.setattr(rendering, "pdf", down)
    refused = await _save(client, me, lists, projects=[])
    assert refused.status_code == 503, refused.text
    assert (await _lists(client, me))["revision"] == lists["revision"]


async def test_a_draft_only_job_and_its_salary_survive_a_profile_save(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _published(client, mint_token)
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    draft["content"]["experience"].append(TITAN)
    said = {**draft["records"], "jobs": [*draft["records"]["jobs"], TITAN_ANSWERS]}
    body = {"template_key": "modern", "content": draft["content"], "records": said}
    assert (await client.put(DRAFT, json=body, headers=me["headers"])).status_code == 200
    lists = await _lists(client, me)
    assert "Titan" not in _companies(lists)
    await _ok(client, me, lists, projects=[])
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    assert "Titan" in _companies(draft["content"]) and draft["content"]["projects"] == []
    assert 990_000 in [job["annual_salary"] for job in draft["records"]["jobs"]]


async def test_a_typed_second_job_survives_a_later_upload(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token)
    lists = await _lists(client, me)
    assert lists["resume"] == "NONE" and len(lists["experience"]) == 1
    await _ok(client, me, lists, experience=[*lists["experience"], TITAN])
    vid, _ = await _upload(me, FILE)
    saved = await client.post(
        DETAILS.replace("/details", f"/resume/{vid}/save"), json={}, headers=me["headers"]
    )
    assert saved.status_code == 200, saved.text
    assert {"Titan", "Reliance"} <= set(_companies(await _lists(client, me)))
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    assert {"Titan", "Reliance"} <= set(_companies(draft["content"]))


async def test_a_typed_job_is_shown_beside_a_waiting_upload_and_a_save_keeps_its_salary(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token)
    typed = (await _saved(client, me))["details"]
    await _upload(me, FILE)
    lists = await _lists(client, me)
    assert set(_companies(lists)) == {typed["company_name"], "Reliance"}
    after = await _ok(client, me, lists, projects=[MAP])
    paid = {job["company_name"]: job["annual_salary"] for job in after["records"]["jobs"]}
    assert paid[typed["company_name"]] == typed["annual_salary"]


async def test_a_salary_alone_leaves_a_waiting_upload_to_be_approved_as_it_is(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    vid, fid = await _upload(me, FILE)
    lists = await _lists(client, me)
    lists["records"]["jobs"][0]["annual_salary"] = 212_345
    await _ok(client, me, lists)
    state = (await client.get(STATE, headers=me["headers"])).json()
    assert state["review_version_id"] == str(vid)
    approved = await _approve(client, me, resume_version_id=vid)
    assert approved.status_code == 200, approved.text
    saved = await _saved(client, me)
    assert saved["resume_file_id"] == fid
    assert saved["details"]["annual_salary"] == 212_345


async def test_an_upload_we_could_not_read_stays_on_offer(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token)
    vid, _ = await _upload(me, None)
    await _ok(client, me, await _lists(client, me), projects=[MAP])
    state = (await client.get(STATE, headers=me["headers"])).json()
    assert state["review_version_id"] == str(vid)
    approved = await _approve(client, me, resume_version_id=vid)
    assert approved.status_code == 200, approved.text
    assert [p["name"] for p in (await _lists(client, me))["projects"]] == ["Campus map"]


async def test_the_work_status_follows_the_first_and_the_last_job_only(
    client: Any, mint_token: Any, s3: Any
) -> None:
    async def status(lists: Any) -> str:
        return str(lists["profile"]["details"]["work_status"])

    me = await _onboarded(client, mint_token, answers=False)
    lists = await _ok(client, me, await _lists(client, me), no_job_yet=True)
    assert await status(lists) == "FRESHER"
    lists = await _ok(client, me, lists, experience=[PLACEMENT])
    assert await status(lists) == "FRESHER"
    lists = await _ok(client, me, lists, experience=[*lists["experience"], BANK])
    assert await status(lists) == "EXPERIENCED"
    assert lists["profile"]["details"]["company_name"] == "HDFC Bank"
    lists = await _ok(client, me, lists, experience=[PLACEMENT])
    assert await status(lists) == "FRESHER"
    assert lists["profile"]["details"]["company_name"] == ""
    # A placement they counted as work, and a fresher with a past job.
    for said, jobs in (("EXPERIENCED", [PLACEMENT]), ("FRESHER", [SHOP])):
        lists = await _ok(client, me, lists, experience=jobs)
        await _sql(
            "UPDATE candidate_profiles SET career=jsonb_set(career,'{details}',"
            "career->'details' || jsonb_build_object('work_status',CAST(:s AS text),"
            "'experience_years',0,'experience_months',0)) WHERE user_id=:u",
            s=said,
            u=str(me["id"]),
        )
        lists = await _ok(client, me, await _lists(client, me), projects=[{"name": said}])
        assert await status(lists) == said


async def test_a_long_phd_keeps_its_passing_year_and_basic_details_still_save(
    client: Any, mint_token: Any, s3: Any
) -> None:
    # The PhD is the highest study because our list says so, and a new database has no list.
    async with sessions(_seed_url())() as session, session.begin():
        await seed(session, ROWS)
    me = await _published(client, mint_token)
    lists = await _lists(client, me)
    phd = {
        "qualification": "PhD",
        "institution": "IISc",
        "start_date": "2010",
        "end_date": "2019",
    }
    lists = await _ok(client, me, lists, education=[*lists["education"], phd])
    details = lists["profile"]["details"]
    assert (details["institution"], details["passing_year"]) == ("IISc", 2019)
    assert lists["education"][0]["institution"] == "IISc"
    saved = await client.put(
        DETAILS, json={"details": {**details, "headline": "Physicist"}}, headers=me["headers"]
    )
    assert saved.status_code == 200, saved.text
    longer = [{**lists["education"][1], "start_date": "2010", "end_date": "2019"}]
    refused = await _save(client, me, await _lists(client, me), education=longer)
    assert refused.status_code == 422
    assert refused.json()["params"] == {
        "section": "education",
        "entry": 0,
        "field": "end_date",
        "reason": "TOO_LONG",
    }


async def test_an_installed_apps_headline_save_keeps_a_one_month_job(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _published(client, mint_token)
    lists = await _lists(client, me)
    short = {**TITAN, "is_current": False, "end_date": "2025-01"}
    lists = await _ok(client, me, lists, experience=[short])
    details = lists["profile"]["details"]
    assert (details["employment_start"], details["employment_end"]) == ("2025-01", "2025-01")
    sent = {**details, "employment_end": "", "headline": "Lead"}
    saved = await client.put(DETAILS, json={"details": sent}, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    assert saved.json()["details"]["employment_end"] == "2025-01"
    assert (await _lists(client, me))["experience"][0]["end_date"] == "2025-01"


async def test_an_untouched_date_we_cannot_print_never_blocks_anything(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _published(client, mint_token)
    dated = [{"name": "Tally", "issue_date": "Summer '22"}]
    await _sql(
        "UPDATE candidate_profiles SET career=jsonb_set(career,"
        "'{professional,certifications}',CAST(:c AS jsonb)) WHERE user_id=:u",
        c=json.dumps(dated),
        u=str(me["id"]),
    )
    lists = await _lists(client, me)
    lists["records"]["jobs"][0]["annual_salary"] = 700_000
    lists = await _ok(client, me, lists)
    assert lists["profile"]["professional"]["certifications"][0]["issue_date"] == "Summer '22"
    await _ok(client, me, lists, projects=[])


async def test_marks_in_their_own_words_and_a_link_we_read_badly_do_not_stop_a_save(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    file = {**FILE, "projects": [{"name": "Map", "url": "GitHub"}]}
    vid, _ = await _upload(me, file)
    assert (await _approve(client, me, resume_version_id=vid)).status_code == 200
    lists = await _lists(client, me)
    study = {"qualification": "12th", "institution": "Modern School", "grade": "450/500"}
    lists = await _ok(client, me, lists, education=[study], resume_choice="KEEP")
    project = {**lists["projects"][0], "description": "Drew the campus map."}
    lists = await _ok(client, me, lists, projects=[project], resume_choice="KEEP")
    assert lists["projects"][0]["url"] == "GitHub" and lists["education"][0]["grade"] == "450/500"


async def test_a_new_job_makes_a_fresher_experienced_though_a_job_was_there(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _with_file(client, mint_token)
    fresher = {"phone": "+919820011223", "work_status": "FRESHER"}
    saved = await client.put(DETAILS, json={"details": fresher}, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    lists = await _lists(client, me)
    assert lists["experience"], "the job is still on the resume"
    said = {**lists["records"], "jobs": [TITAN_ANSWERS, *lists["records"]["jobs"]]}
    jobs = [TITAN, *lists["experience"]]
    after = await _ok(client, me, lists, experience=jobs, records=said, resume_choice="KEEP")
    details = after["profile"]["details"]
    assert (details["work_status"], details["company_name"]) == ("EXPERIENCED", "Titan")
    assert details["annual_salary"] == 990_000


async def test_a_total_they_typed_stays_until_the_dates_change(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _with_file(client, mint_token)
    found = (await client.get(DETAILS, headers=me["headers"])).json()
    typed = {**found["details"], "experience_years": 9, "experience_months": 2}
    saved = await client.put(DETAILS, json={"details": typed}, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    lists = await _lists(client, me)
    assert lists["records"]["experience_years"] is None
    jobs = [{**lists["experience"][0], "highlights": ["Ran the till"]}]
    after = await _ok(client, me, lists, experience=jobs, resume_choice="KEEP")
    details = after["profile"]["details"]
    assert (details["experience_years"], details["experience_months"]) == (9, 2)
    jobs = [{**after["experience"][0], "end_date": "2021-12"}]
    after = await _ok(client, me, after, experience=jobs, resume_choice="KEEP")
    assert after["profile"]["details"]["experience_years"] == 2


@pytest.mark.parametrize(
    ("section", "entry", "field", "reason"),
    [
        ("experience", {**SHOP, "end_date": "2019-12"}, "end_date", "END_BEFORE_START"),
        ("experience", {**BANK, "start_date": "2099-01"}, "start_date", "TOO_FAR_AHEAD"),
        ("education", {"start_date": "2099"}, "start_date", "TOO_FAR_AHEAD"),
        ("education", {"grade": "11 CGPA"}, "grade", "TOO_HIGH"),
        ("projects", {"name": "X", "url": "not a link"}, "url", "NOT_A_LINK"),
    ],
)
async def test_a_changed_entry_that_cannot_be_right_is_named(
    client: Any, mint_token: Any, s3: Any, section: str, entry: Any, field: str, reason: str
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    refused = await _save(client, me, await _lists(client, me), **{section: [entry]})
    assert refused.status_code == 422, refused.text
    assert refused.json()["code"] == "career_entry_invalid"
    assert refused.json()["params"] == {
        "section": section,
        "entry": 0,
        "field": field,
        "reason": reason,
    }


HINDI = {"name": "Hindi", "proficiency": "Native"}


async def test_languages_are_read_and_changed_with_the_lists(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _published(client, mint_token)
    lists = await _lists(client, me)
    before = await _versions(me)
    after = await _ok(client, me, lists, languages=[HINDI, {"name": "", "proficiency": ""}])
    assert after["languages"] == [HINDI], "an empty one is not printed"
    assert after["profile"]["professional"]["languages"] == [HINDI]
    assert await _versions(me) == before + 1, "the resume says it too"
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    assert draft["content"]["languages"] == [HINDI]
    # An installed app does not know of them: its save leaves them as they are.
    kept = await _ok(client, me, after)
    assert kept["languages"] == [HINDI] and await _versions(me) == before + 1
    assert (await _ok(client, me, kept, languages=[]))["languages"] == []


async def test_a_language_waits_in_the_draft_until_something_is_published(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, _ = await _built(client, mint_token)
    lists = await _lists(client, me)
    assert lists["resume"] == "NONE"
    before = await _versions(me)
    assert (await _ok(client, me, lists, languages=[HINDI]))["languages"] == [HINDI]
    assert await _versions(me) == before
    refused = await _save(client, me, lists, languages=[])
    assert refused.json()["code"] == "profile_changed", "a language makes an older copy older"


async def test_a_language_asks_about_a_file_of_their_own(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _with_file(client, mint_token)
    lists = await _lists(client, me)
    refused = await _save(client, me, lists, languages=[HINDI])
    assert (refused.status_code, refused.json()["code"]) == (409, "resume_choice_needed")
    kept = await _ok(client, me, lists, languages=[HINDI], resume_choice="KEEP")
    assert kept["languages"] == [HINDI] and kept["resume"] == "FILE"
