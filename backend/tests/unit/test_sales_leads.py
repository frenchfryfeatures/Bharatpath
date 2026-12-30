"""The sales follow-up list's rules, without a database (2026-10-13)."""

from __future__ import annotations

import itertools
import typing

import pytest

from app.core.staff_permissions import BY_KEY, SYSTEM_ROLES, role_permission_refusal
from app.modules.admin.domain import (
    LEAD_STAGES,
    UNPAID_STAGES,
    LeadStage,
    lead_stage,
)


def test_the_list_is_no_wider_a_door_to_contacts_than_the_candidate_page() -> None:
    """It carries whole phone numbers and emails, so it is held only beside
    the permission that reads one: the catalogue says so, a custom role
    without it is refused, and the route checks both (`ROUTE_PERMISSION`)."""
    assert BY_KEY["candidates.leads"].requires == ("candidate_contact.view",)
    assert role_permission_refusal({"candidates.leads"}) == "role_permission_requires_another"
    for role in SYSTEM_ROLES.values():
        if "candidates.leads" in role.permissions:
            assert "candidate_contact.view" in role.permissions, role.key


def test_the_stage_names_agree() -> None:
    assert set(typing.get_args(LeadStage)) == set(LEAD_STAGES)
    assert set(UNPAID_STAGES) == set(LEAD_STAGES) - {"PAID", "COLLEGE_SEAT"}


@pytest.mark.parametrize(
    ("paid", "seated", "downloaded", "completed", "stage"),
    [
        (True, True, True, True, "PAID"),
        (False, True, True, True, "COLLEGE_SEAT"),
        (False, False, True, False, "RESUME_DOWNLOADED"),
        (False, False, False, True, "PROFILE_COMPLETE"),
        (False, False, False, False, "SIGNED_UP"),
    ],
)
def test_the_first_stage_that_holds_wins(
    paid: bool, seated: bool, downloaded: bool, completed: bool, stage: str
) -> None:
    assert (
        lead_stage(paid=paid, seated=seated, downloaded=downloaded, profile_completed=completed)
        == stage
    )


def test_an_approved_resume_comes_after_a_download_and_before_the_questions() -> None:
    facts = {"paid": False, "seated": False, "profile_completed": True, "approved": True}
    assert lead_stage(downloaded=False, **facts) == "RESUME_READY"
    assert lead_stage(downloaded=True, **facts) == "RESUME_DOWNLOADED"


def test_every_combination_has_exactly_one_stage() -> None:
    for facts in itertools.product((False, True), repeat=4):
        paid, seated, downloaded, completed = facts
        assert (
            lead_stage(paid=paid, seated=seated, downloaded=downloaded, profile_completed=completed)
            in LEAD_STAGES
        )
