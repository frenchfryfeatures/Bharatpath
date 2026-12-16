"""The profile's Preferences tab (2026-11-23): what is stored, what is never
asked, and how each answer moves the job engine's ranking."""

from __future__ import annotations

from typing import Any

import pytest
from pydantic import ValidationError

from app.modules.candidate.career import CareerDetails, match_terms
from app.modules.candidate.career_service import KEPT_CAREER_BLOCKS, _kept_blocks
from app.modules.candidate.preferences import (
    JobPreferences,
    PreferencesPayload,
    stored_preferences,
)
from app.modules.jobs.domain import JobFacts, MatchTerms, meets_experience, score_job


def test_preferences_ask_nothing_about_who_someone_is() -> None:
    """Invariant 5 / C3: nothing here could steer who sees which job."""
    asked = set(PreferencesPayload.model_fields)
    assert asked == {
        "preferred_roles",
        "preferred_industries",
        "work_modes",
        "job_types",
        "open_to_relocation",
        "shifts",
        "travel",
        "available_from",
        "commute_origin",
        "relocation",
        "preferred_locations",
        "preferred_salary",
        "preferred_salary_currency",
    }
    # The exact list above is the guarantee; these spot-check the usual suspects.
    for forbidden in ("gender", "marital_status", "annual_salary"):
        assert forbidden not in asked


def test_choices_are_trimmed_deduplicated_and_capped() -> None:
    prefs = JobPreferences(
        preferred_roles=[" Data Analyst ", "data analyst", "Accountant"],
        work_modes=["REMOTE", "REMOTE", "HYBRID"],
    )
    assert prefs.preferred_roles == ["Data Analyst", "Accountant"]
    assert prefs.work_modes == ["REMOTE", "HYBRID"]
    with pytest.raises(ValidationError):
        JobPreferences(preferred_roles=[f"Role {i}" for i in range(6)])
    with pytest.raises(ValidationError):
        JobPreferences.model_validate({"work_modes": ["ANYWHERE"]})


def test_a_missing_or_malformed_block_reads_as_no_preference() -> None:
    assert stored_preferences(None) == JobPreferences()
    assert stored_preferences({"preferences": "nonsense"}) == JobPreferences()
    assert stored_preferences({"preferences": {"work_modes": ["MOON"]}}) == JobPreferences()


def test_saving_the_onboarding_form_keeps_the_preferences() -> None:
    """Every writer of `career` rebuilds it; the block must ride along."""

    from types import SimpleNamespace

    profile = SimpleNamespace(
        career={"details": {}, "preferences": {"work_modes": ["REMOTE"]}, "completed": True}
    )
    assert "preferences" in KEPT_CAREER_BLOCKS
    assert _kept_blocks(profile) == {"preferences": {"work_modes": ["REMOTE"]}}  # type: ignore[arg-type]
    assert _kept_blocks(None) == {}


def test_preferred_roles_and_industries_lead_the_terms() -> None:
    details = CareerDetails(key_skills=["SQL"], job_role="Clerk", industry="Retail")
    terms = match_terms(
        details,
        preferences=JobPreferences(
            preferred_roles=["Data Analyst"], preferred_industries=["Banking"]
        ),
    )
    assert {"data", "analyst", "clerk"} <= terms.title_words
    assert {"banking", "retail"} <= terms.industries


def _job(**fields: object) -> JobFacts:
    return JobFacts(**{"title": "Analyst", "skills": ["SQL"], **fields})  # type: ignore[arg-type]


def test_a_chosen_work_mode_ranks_above_another() -> None:
    terms = MatchTerms.build(skills=["sql"], work_modes=["HYBRID"])
    hybrid = score_job(terms, _job(work_mode="HYBRID"))
    onsite = score_job(terms, _job(work_mode="ONSITE"))
    assert hybrid and onsite and hybrid.relevance > onsite.relevance
    assert "WORK_MODE_MATCH" in hybrid.reasons


def test_a_chosen_job_type_ranks_above_another() -> None:
    terms = MatchTerms.build(skills=["sql"], job_types=["INTERNSHIP"])
    internship = score_job(terms, _job(job_type="INTERNSHIP"))
    contract = score_job(terms, _job(job_type="CONTRACT"))
    assert internship and contract and internship.relevance > contract.relevance
    assert "JOB_TYPE_MATCH" in internship.reasons


def test_relocation_softens_a_place_that_is_not_preferred() -> None:
    staying = MatchTerms.build(skills=["sql"], locations=["pune"])
    moving = MatchTerms.build(skills=["sql"], locations=["pune"], open_to_relocation=True)
    job = _job(location="Delhi", work_mode="ONSITE")
    assert score_job(moving, job).relevance > score_job(staying, job).relevance  # type: ignore[union-attr]


def test_no_preference_changes_nothing() -> None:
    """An empty tab must rank exactly as before it existed."""
    details = CareerDetails(key_skills=["SQL"], job_role="Analyst", preferred_locations=["Pune"])
    assert match_terms(details) == match_terms(details, preferences=JobPreferences())


@pytest.mark.parametrize(
    ("terms", "good", "bad", "reason"),
    [
        ({"shifts": ["NIGHT"]}, {"shift": "NIGHT"}, {"shift": "DAY"}, "SHIFT_MATCH"),
        ({"travel": "OCCASIONAL"}, {"travel": "NONE"}, {"travel": "FREQUENT"}, "TRAVEL_MATCH"),
        (
            {"available_days": 15},
            {"notice_period": "30_DAYS"},
            {"notice_period": "IMMEDIATE"},
            "AVAILABILITY_MATCH",
        ),
    ],
)
def test_work_requirements_refine_ranking_only_when_known(
    terms: dict[str, Any], good: dict[str, Any], bad: dict[str, Any], reason: str
) -> None:
    base = MatchTerms.build(skills=["sql"])
    candidate = MatchTerms.build(skills=["sql"], **terms)
    yes = score_job(candidate, _job(**good))
    no = score_job(candidate, _job(**bad))
    neutral = score_job(candidate, _job())
    assert yes and no and neutral and yes.relevance > neutral.relevance > no.relevance
    assert reason in yes.reasons and reason not in no.reasons
    assert score_job(base, _job(**good)) == score_job(base, _job()) == neutral
    assert score_job(candidate, JobFacts(title="Unrelated", **good)) is None


def test_apprenticeship_is_an_employment_kind() -> None:
    terms = MatchTerms.build(skills=["sql"], job_types=["APPRENTICESHIP"])
    match = score_job(terms, _job(job_type="FULL_TIME", employment_type="APPRENTICESHIP"))
    assert match and "JOB_TYPE_MATCH" in match.reasons


def test_relocation_requires_explicit_state() -> None:
    terms = MatchTerms.build(
        skills=["sql"], locations=["Pune"], relocation="WITHIN_STATE", state_code="MH"
    )
    same = score_job(terms, _job(location="Mumbai, Maharashtra"))
    other = score_job(terms, _job(location="Noida, Uttar Pradesh"))
    assert same and other and same.relevance > other.relevance
    assert score_job(terms, _job(location="Mumbai")) == score_job(terms, _job(location=None))


def test_optional_commute_and_degree_refine_relevant_jobs() -> None:
    prefs = JobPreferences(commute_origin=(28.3321, 77.1334))
    assert prefs.commute_origin == (28.33, 77.13)
    terms = MatchTerms.build(
        skills=["sql"], commute_origin=prefs.commute_origin, qualifications=["B.Com", "Finance"]
    )
    office = JobFacts(
        title="Analyst",
        skills=["SQL"],
        work_mode="ONSITE",
        pin=(28.34, 77.13),
        radius_km=5,
        degrees=["B.Com · Finance"],
    )
    match = score_job(terms, office)
    assert match and {"NEARBY", "DEGREE_MATCH"} <= set(match.reasons)
    neutral = score_job(MatchTerms.build(skills=["sql"]), office)
    assert neutral and neutral.relevance < match.relevance
    assert score_job(terms, JobFacts(title="Other", pin=office.pin, radius_km=5)) is None


def test_explicit_fresher_requirement_only_blocks_known_experience() -> None:
    for months in (0, None):
        assert meets_experience(have_months=months, minimum_months=0, freshers_only=True)
    assert not meets_experience(have_months=1, minimum_months=0, freshers_only=True)
    assert meets_experience(have_months=1, minimum_months=0)
