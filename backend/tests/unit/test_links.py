"""What a link one person gives another may be, and what a name in our emails may hold."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from app.core.links import is_shareable_link, plain_name
from app.modules.college.schemas import (
    CollegeResponse,
    CreateCollegeRequest,
    UpdateCollegeRequest,
)
from app.modules.employer.schemas import (
    CreateOrganisationRequest,
    OrganisationResponse,
    UpdateOrganisationRequest,
)

#: The website's own tests read this list as well (`frontend/lib/https-link.ts`).
NAMES = json.loads(
    (Path(__file__).parents[1] / "fixtures" / "organisation_names.json").read_text("utf-8")
)


@pytest.mark.parametrize(
    "link",
    [
        "https://careers.example.test/apply/backend",
        "https://meet.example.test/abc-defg-hij?pwd=1#start",
        "https://example.test:8443/apply",
        "https://example.test/@company/jobs/1",
        "https://example.test/apply?mail=hr@example.test",
        "https://नौकरी.example.test/",
    ],
)
def test_an_ordinary_https_link_may_be_passed_on(link: str) -> None:
    assert is_shareable_link(link)


@pytest.mark.parametrize(
    "link",
    [
        "",
        "https://",
        "https:///apply",
        "https://localhost/apply",
        "http://careers.example.test/apply",
        "careers.example.test/apply",
        "javascript:alert(1)",
        "https://user:pw@careers.example.test/",
        "https://known-site.test@careers.example.test/",
        "https://@careers.example.test/",
        "https://careers.example.test/apply now",
        "https://careers.example.test/\napply",
        "https://[careers.example.test/",
    ],
)
def test_a_link_that_is_broken_or_hides_where_it_goes_may_not(link: str) -> None:
    assert not is_shareable_link(link)


@pytest.mark.parametrize("name", NAMES["accepted"])
def test_an_ordinary_organisation_name_is_left_alone(name: str) -> None:
    assert plain_name(name) == name


@pytest.mark.parametrize(
    "name",
    [
        *NAMES["refused"],
        # A one-line box cannot hold these, so they are only ours.
        "Example College\nRead this",
        "Example College\r",
        "Example College\u2028Read this",
    ],
)
def test_a_name_carries_no_address_and_no_second_line(name: str) -> None:
    with pytest.raises(ValueError, match="a name cannot hold"):
        plain_name(name)


@pytest.mark.parametrize(
    ("model", "field", "rest"),
    [
        (CreateCollegeRequest, "name", {"institution_type": "ITI"}),
        (UpdateCollegeRequest, "name", {}),
        (CreateOrganisationRequest, "legal_name", {}),
        (UpdateOrganisationRequest, "legal_name", {}),
        (UpdateOrganisationRequest, "trade_name", {}),
    ],
)
def test_every_place_an_organisation_is_named_holds_the_rule(
    model: Any, field: str, rest: dict[str, str]
) -> None:
    """Staff making an account go through the two Create models as well."""
    assert getattr(model(**{field: "St. Xavier's College"}, **rest), field)
    for bad in ("Example https://example.test", "Example example.in", "Example\nRead this"):
        with pytest.raises(ValidationError) as refused:
            model(**{field: bad}, **rest)
        assert [error["loc"] for error in refused.value.errors()] == [(field,)]


def test_a_name_stored_before_the_rule_still_reads_back() -> None:
    name = "Work@Example www.example.test"
    college = CollegeResponse(
        tenant_id=uuid.uuid4(), name=name, institution_type="ITI", created_at=datetime.now(UTC)
    )
    employer = OrganisationResponse(tenant_id=uuid.uuid4(), legal_name=name, kyb_status="DRAFT")
    assert college.name == employer.legal_name == name
