from __future__ import annotations

import io
import uuid
from datetime import UTC, date, datetime
from types import SimpleNamespace
from unittest.mock import ANY, AsyncMock

import pytest
from pydantic import ValidationError
from pypdf import PdfWriter

from app.core.errors import PermissionDeniedError
from app.core.tenant import TenantContext
from app.modules.candidate import career_service
from app.modules.candidate.career import (
    CareerDetails,
    CareerSaveRequest,
    form_fields,
    future_dates,
    missing_required,
    trimmed,
)
from app.modules.candidate.extraction import extraction_schema
from app.modules.resume.preview import render_pdf


def fresher(**updates) -> CareerDetails:
    base = {
        "phone": "+919876543210",
        "work_status": "FRESHER",
        "current_city": "Pune",
        "key_skills": ["Python"],
        "highest_qualification": "Graduate",
        "course": "BSc",
        "course_type": "FULL_TIME",
        "institution": "University",
        "starting_year": 2020,
        "passing_year": 2023,
        "gender": "PREFER_NOT_TO_SAY",
        **updates,
    }
    return CareerDetails(**base)


def context(role="CANDIDATE", tenant_id=None):
    return TenantContext(user_id=uuid.uuid4(), tenant_id=tenant_id, role=role, pool="CANDIDATE")


def test_fresher_does_not_need_employment_salary_or_preferences_but_requires_gender():
    assert missing_required(fresher()) == []
    assert missing_required(fresher().model_copy(update={"key_skills": []})) == []
    assert missing_required(fresher().model_copy(update={"gender": ""})) == ["gender"]


def test_experienced_candidate_without_current_job_needs_previous_employment():
    details = fresher().model_copy(
        update={"work_status": "EXPERIENCED", "currently_employed": "NO", "key_skills": []}
    )
    assert set(missing_required(details)) == {
        "experience_years",
        "company_name",
        "job_title",
        "employment_start",
        "employment_end",
        "annual_salary",
    }
    assert (
        missing_required(
            details.model_copy(
                update={
                    "experience_months": 1,
                    "company_name": "Previous company",
                    "job_title": "Engineer",
                    "employment_start": "2020-01",
                    "employment_end": "2023-01",
                    "annual_salary": 500000,
                }
            )
        )
        == []
    )


def test_current_job_requires_company_title_and_start_but_not_end():
    details = fresher().model_copy(
        update={
            "work_status": "EXPERIENCED",
            "currently_employed": "YES",
            "experience_years": 2,
            "key_skills": [],
        }
    )
    assert set(missing_required(details)) == {
        "company_name",
        "job_title",
        "employment_start",
        "annual_salary",
    }


def test_previous_employment_is_validated_instead_of_discarded():
    with pytest.raises(ValidationError):
        CareerDetails(
            work_status="EXPERIENCED", currently_employed="NO", employment_start="not a month"
        )
    details = CareerDetails(
        work_status="EXPERIENCED",
        currently_employed="NO",
        company_name="Previous company",
        employment_start="2020-01",
        employment_end="2023-01",
    )
    assert details.company_name == "Previous company"
    assert details.notice_period == "IMMEDIATE"


@pytest.mark.parametrize(
    ("values", "refused"),
    [
        ({"employment_start": "2026-12", "starting_year": 2026, "passing_year": 2033}, []),
        ({"employment_start": "2027-01"}, ["employment_start"]),
        ({"employment_start": "2020-01", "employment_end": "2027-01"}, ["employment_end"]),
        ({"starting_year": 2027}, ["starting_year"]),
        ({"passing_year": 2034}, ["passing_year"]),
        (
            {
                "employment_start": "2098-01",
                "employment_end": "2099-01",
                "starting_year": 2095,
                "passing_year": 2099,
            },
            ["employment_start", "employment_end", "starting_year", "passing_year"],
        ),
        ({}, []),
    ],
)
def test_a_work_or_study_date_cannot_be_ahead_of_today(values, refused):
    # The model itself takes them: it also reads profiles saved before the rule.
    details = CareerDetails(work_status="EXPERIENCED", currently_employed="NO", **values)
    assert future_dates(details, date(2026, 12, 31)) == refused


def test_spaces_are_not_an_answer():
    details = trimmed(fresher(institution="   ", headline=" Analyst ", key_skills=[" SQL ", "  "]))
    assert (details.institution, details.headline, details.key_skills) == ("", "Analyst", ["SQL"])
    assert missing_required(details) == ["institution"]
    assert trimmed(fresher()) == fresher()


def test_current_job_discards_employment_end():
    details = CareerDetails(currently_employed="YES", employment_end="invalid")
    assert details.employment_end == ""


@pytest.mark.parametrize(
    "values",
    [
        {"phone": "9876543210"},
        {"experience_months": 12},
        {"experience_years": 61},
        {"experience_years": -1},
        {"experience_months": 1.5},
        {"key_skills": ["Python"] * 101},
        {"annual_salary": -1},
        {"employment_start": "2025-13"},
        {"employment_start": "2025-01", "employment_end": "2024-12"},
        {"starting_year": 2024, "passing_year": 2020},
        {"work_status": "FRESHER", "experience_years": 2},
        {"preferred_locations": ["A", "B", "C", "D", "E", "F"]},
        {"gender": "invented"},
    ],
)
def test_invalid_details_are_refused(values):
    with pytest.raises(ValidationError):
        CareerDetails(**values)


def test_authentication_secrets_are_never_profile_fields():
    with pytest.raises(ValidationError):
        CareerDetails(password="not stored")
    assert not {"password", "confirm_password", "email"} & CareerDetails.model_fields.keys()


def test_both_clients_receive_all_fields_once():
    fields = form_fields()
    answer_keys = CareerDetails.model_fields.keys() - {
        "industry_id",
        "department_id",
        "role_category_id",
        "job_role_id",
        "taxonomy_others",
        "specialization_name",
        "highest_qualification_id",
        "course_id",
        "specialization_id",
        "education_others",
    }
    assert {field["key"] for field in fields} == answer_keys
    assert len(fields) == len(answer_keys)
    assert next(field for field in fields if field["key"] == "gender")["required"]
    assert not next(field for field in fields if field["key"] == "key_skills")["required"]


def test_existing_location_is_used_before_resume_prefill():
    row = SimpleNamespace(career={}, city="Pune", updated_at=datetime.now(UTC))
    assert career_service._response(row).details.current_city == "Pune"


@pytest.mark.asyncio
async def test_only_candidate_can_save_details():
    with pytest.raises(PermissionDeniedError):
        await career_service.save_details(
            AsyncMock(),
            ctx=context("EMPLOYER_OWNER", uuid.uuid4()),
            payload=CareerSaveRequest(details=fresher()),
        )


@pytest.mark.asyncio
async def test_incomplete_completion_is_rejected_before_writing(monkeypatch):
    monkeypatch.setattr(career_service.repository, "get_profile", AsyncMock(return_value=None))
    write = AsyncMock()
    monkeypatch.setattr(career_service.repository, "set_career", write)
    with pytest.raises(career_service.CareerIncompleteError) as failure:
        await career_service.save_details(
            AsyncMock(),
            ctx=context(),
            payload=CareerSaveRequest(details=CareerDetails(), complete=True),
        )
    assert "phone" in failure.value.params["fields"]
    assert "full_name" in failure.value.params["fields"]
    write.assert_not_awaited()


@pytest.mark.asyncio
async def test_unemployed_experienced_candidate_completes_with_previous_job(monkeypatch):
    monkeypatch.setattr(
        "app.modules.education_taxonomy.service.validate_profile",
        AsyncMock(side_effect=lambda session, details, previous, user_id: details),
    )
    # No confirmed resume and no builder draft: there is no document to refresh.
    monkeypatch.setattr(
        "app.modules.resume_builder.service.has_draft", AsyncMock(return_value=False)
    )
    ctx = context()
    row = SimpleNamespace(
        career={},
        full_name="Kavya Iyer",
        city=None,
        primary_resume_id=None,
        updated_at=datetime.now(UTC),
    )
    monkeypatch.setattr(career_service.repository, "get_profile", AsyncMock(return_value=row))
    version_id = uuid.uuid4()
    create_version = AsyncMock(return_value=SimpleNamespace(id=version_id))
    monkeypatch.setattr(career_service.resume_service, "create_manual_version", create_version)
    monkeypatch.setattr(
        career_service.resume_service,
        "latest_version_for_profile",
        AsyncMock(
            return_value=SimpleNamespace(
                id=version_id, resume_file_id=None, parsed={}, source="MANUAL"
            )
        ),
    )
    monkeypatch.setattr(
        career_service.resume_service,
        "edit_version",
        AsyncMock(return_value=SimpleNamespace(id=uuid.uuid4())),
    )

    async def write(session, *, user_id, career, city):
        row.career = career
        return row

    monkeypatch.setattr(career_service.repository, "set_career", write)
    details = CareerDetails.model_validate(
        {
            **fresher().model_dump(),
            "work_status": "EXPERIENCED",
            "currently_employed": "NO",
            "experience_years": 2,
            "company_name": "Previous company",
            "job_title": "Engineer",
            "employment_start": "2020-01",
            "employment_end": "2023-01",
            "experience_months": 6,
            "annual_salary": 500000,
            "key_skills": [],
        }
    )
    result = await career_service.save_details(
        AsyncMock(), ctx=ctx, payload=CareerSaveRequest(details=details, complete=True)
    )
    assert result.completed
    # Profile saves never create or rewrite a CV (14bb50b, 2026-11-18): the
    # previous job is kept on the profile, and no MANUAL version is written.
    create_version.assert_not_awaited()
    assert result.resume_version_id is None
    assert row.career["details"]["company_name"] == "Previous company"
    assert row.career["details"]["employment_start"] == "2020-01"


@pytest.mark.asyncio
async def test_owner_scoped_resume_and_revision_without_scoring(monkeypatch):
    monkeypatch.setattr(
        "app.modules.education_taxonomy.service.validate_profile",
        AsyncMock(side_effect=lambda session, details, previous, user_id: details),
    )
    # No confirmed resume and no builder draft: there is no document to refresh.
    monkeypatch.setattr(
        "app.modules.resume_builder.service.has_draft", AsyncMock(return_value=False)
    )
    ctx = context()
    version_id = uuid.uuid4()
    revised_id = uuid.uuid4()
    file_id = uuid.uuid4()
    row = SimpleNamespace(
        career={},
        full_name="Kavya Iyer",
        city=None,
        primary_resume_id=None,
        updated_at=datetime.now(UTC),
    )
    monkeypatch.setattr(career_service.repository, "get_profile", AsyncMock(return_value=row))
    version_read = AsyncMock(
        return_value=SimpleNamespace(
            id=version_id,
            parsed={"raw_text": "Original employment and education resume text"},
            resume_file_id=file_id,
            source="UPLOAD",
        )
    )
    monkeypatch.setattr(career_service.resume_service, "latest_version_for_profile", version_read)
    revise = AsyncMock(return_value=SimpleNamespace(id=revised_id))
    monkeypatch.setattr(career_service.resume_service, "edit_version", revise)

    async def write(session, *, user_id, career, city):
        assert user_id == ctx.user_id
        row.career = career
        return row

    monkeypatch.setattr(career_service.repository, "set_career", write)
    result = await career_service.save_details(
        AsyncMock(),
        ctx=ctx,
        payload=CareerSaveRequest(
            details=fresher(gender="PREFER_NOT_TO_SAY", annual_salary=100),
            resume_version_id=version_id,
            complete=True,
        ),
    )
    version_read.assert_awaited_once_with(ANY, user_id=ctx.user_id, resume_version_id=version_id)
    # The owner's CV is linked as it is; the profile's answers (gender and
    # salary included) are never written into it (14bb50b, 2026-11-18).
    assert result.resume_version_id == version_id
    assert result.resume_file_id == file_id
    assert result.completed
    revise.assert_not_awaited()


def test_the_largest_team_is_an_optional_employment_answer_for_the_profile_only():
    """Moved from its own section on 2026-12-26. Sign-up never asks it, and an
    app that has not heard of `PROFILE` leaves the field out."""
    field = next(f for f in form_fields() if f["key"] == "team_size_managed")
    assert (field["section"], field["type"], field["required"]) == ("employment", "number", False)
    assert field["rules"]["visible_when"] == "PROFILE"
    assert missing_required(fresher()) == []
    # Sign-up shows nobody this field, so nothing is read into it from a CV.
    assert "team_size_managed" not in extraction_schema()["properties"]
    # A fresher can have led people too, so becoming one clears nothing here.
    assert fresher(team_size_managed=5).team_size_managed == 5
    for refused in (-1, 100_001):
        with pytest.raises(ValidationError):
            fresher(team_size_managed=refused)


@pytest.mark.asyncio
async def test_an_app_that_does_not_know_the_team_field_never_clears_it(monkeypatch):
    monkeypatch.setattr(
        "app.modules.education_taxonomy.service.validate_profile",
        AsyncMock(side_effect=lambda session, details, previous, user_id: details),
    )
    monkeypatch.setattr(
        "app.modules.resume_builder.service.has_draft", AsyncMock(return_value=False)
    )
    row = SimpleNamespace(
        career={"details": fresher(team_size_managed=5).model_dump(mode="json")},
        full_name="Kavya Iyer",
        city=None,
        primary_resume_id=None,
        updated_at=datetime.now(UTC),
    )

    async def write(session, *, user_id, career, city):
        row.career = career
        return row

    monkeypatch.setattr(career_service.repository, "get_profile", AsyncMock(return_value=row))
    monkeypatch.setattr(career_service.repository, "set_career", write)

    async def save(**answers):
        details = fresher().model_dump(mode="json", exclude={"team_size_managed"}) | answers
        payload = CareerSaveRequest.model_validate({"details": details, "complete": True})
        result = await career_service.save_details(AsyncMock(), ctx=context(), payload=payload)
        return result.details.team_size_managed

    assert await save(headline="Analyst") == 5
    assert await save(team_size_managed=8) == 8
    # Emptying the box is an answer.
    assert await save(team_size_managed=None) is None


def test_pdf_preview_is_local_and_bounded():
    writer = PdfWriter()
    for _ in range(21):
        writer.add_blank_page(width=120, height=160)
    content = io.BytesIO()
    writer.write(content)
    pages, truncated = render_pdf(content.getvalue())
    assert len(pages) == 20
    assert truncated
    assert all(page.startswith("iVBOR") for page in pages)


@pytest.mark.parametrize(
    ("width", "height", "expected"),
    [(595, 842, 1.5), (842, 1191, 900 / 842), (600, 14_400, None), (1, 50_000_000, None)],
    ids=["A4", "A3", "very tall", "tall and thin"],
)
def test_pdf_preview_draws_no_page_past_the_pixel_ceiling(width, height, expected, monkeypatch):
    """The width was capped and the height was not (2026-12-24). A page a CV is
    printed on is drawn exactly as before."""
    import pypdfium2

    from app.modules.resume.hidden_text_render import MAX_PAGE_PIXELS

    class Stopped(Exception):
        """Before anything is drawn, so that a failure costs no memory."""

    scales = []

    def render(page, *, scale):
        scales.append(scale)
        raise Stopped

    monkeypatch.setattr(pypdfium2.PdfPage, "render", render)
    writer = PdfWriter()
    writer.add_blank_page(width=width, height=height)
    content = io.BytesIO()
    writer.write(content)
    with pytest.raises(Stopped):
        render_pdf(content.getvalue())
    if expected:
        assert scales == pytest.approx([expected])
    else:
        assert width * scales[0] * height * scales[0] <= MAX_PAGE_PIXELS * 1.001
        assert height * scales[0] <= MAX_PAGE_PIXELS


@pytest.mark.parametrize(("height", "shown"), [(842, 20), (8_000, 3)], ids=["A4", "tall"])
def test_pdf_preview_of_many_tall_pages_shows_the_first_of_them(height, shown, monkeypatch):
    """All the pages of a preview are held at once and sent as one answer. Cut
    short, it says so, as it does for a file of more than twenty pages."""
    import pypdfium2

    drawn = []

    def render(page, *, scale):
        drawn.append(page.get_width() * scale * page.get_height() * scale)
        return pypdfium2.PdfBitmap.new_native(1, 1, pypdfium2.raw.FPDFBitmap_BGR)

    monkeypatch.setattr(pypdfium2.PdfPage, "render", render)
    writer = PdfWriter()
    for _ in range(20):
        writer.add_blank_page(width=595, height=height)
    content = io.BytesIO()
    writer.write(content)
    pages, truncated = render_pdf(content.getvalue())
    assert (len(pages), truncated) == (shown, shown < 20)
    assert sum(drawn) <= 36_000_000


@pytest.mark.asyncio
async def test_confirmation_requires_payment_before_service_runs(monkeypatch):
    from fastapi import FastAPI
    from httpx import ASGITransport, AsyncClient

    from app.core import deps
    from app.core.errors import AppError, app_error_handler
    from app.modules.resume.router import router

    app = FastAPI()
    app.include_router(router, prefix="/resume")
    app.add_exception_handler(AppError, app_error_handler)
    app.dependency_overrides[deps.current_user] = lambda: context()
    app.dependency_overrides[deps.get_db] = lambda: AsyncMock()
    monkeypatch.setattr(deps, "has_active_subscription", AsyncMock(return_value=False))
    monkeypatch.setattr(deps, "has_active_college_seat", AsyncMock(return_value=False))
    confirm = AsyncMock()
    monkeypatch.setattr(career_service.resume_service, "confirm_version", confirm)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        result = await client.post(f"/resume/versions/{uuid.uuid4()}/confirm")
    assert result.status_code == 402
    confirm.assert_not_awaited()


@pytest.mark.asyncio
async def test_new_profile_routes_refuse_unauthenticated_requests():
    from fastapi import FastAPI
    from httpx import ASGITransport, AsyncClient

    from app.core import deps
    from app.core.errors import AppError, UnauthenticatedError, app_error_handler
    from app.modules.candidate.router import router

    app = FastAPI()
    app.include_router(router, prefix="/candidate")
    app.add_exception_handler(AppError, app_error_handler)

    async def unauthenticated():
        raise UnauthenticatedError()

    app.dependency_overrides[deps.current_user] = unauthenticated
    app.dependency_overrides[deps.get_db] = lambda: AsyncMock()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        for method, path in [
            ("GET", "/profile/form"),
            ("GET", "/profile/details"),
            ("PUT", "/profile/details"),
            ("POST", f"/profile/prefill/{uuid.uuid4()}"),
        ]:
            result = await client.request(method, f"/candidate{path}")
            assert result.status_code == 401
