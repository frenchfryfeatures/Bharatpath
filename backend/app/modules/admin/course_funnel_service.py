"""admin - who looked at a course, and who stopped short of buying it
(2026-12-22). Every look is one audited cross-tenant read, contacts are masked
for every role, and a search is recorded as a search and never as its words:
the rules of `course_analytics_service`, which this sits beside.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction
from app.core.listing import SortOrder, ordering
from app.core.pagination import clamp_limit
from app.core.tenant import TenantContext
from app.modules.admin import course_funnel_repository as repo
from app.modules.admin.analytics_service import _range_meta, _window, _window_out
from app.modules.admin.course_analytics_service import _course_title
from app.modules.admin.course_funnel_schemas import (
    CourseFunnel,
    CourseFunnelPeoplePage,
    CourseFunnelPerson,
    FunnelStage,
)
from app.modules.admin.domain import mask_email, mask_phone
from app.modules.admin.service import _person, _reveal, _sorted
from app.settings import get_settings


def _open_since(now: datetime) -> datetime:
    """A checkout begun after this may still be under way: it is the payment
    `billing` would hand back to somebody pressing Buy again."""
    return now - timedelta(minutes=get_settings().payments_checkout_reuse_minutes)


async def course_funnel(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    code: str,
    start: date | None,
    end: date | None,
    request_id: str | None = None,
) -> CourseFunnel:
    now = datetime.now(UTC)
    window = _window(start, end, now)
    async with _reveal(
        session,
        ctx,
        action=AuditAction.ADMIN_BYPASS_SESSION_OPENED,
        target_type="course",
        target_id=code,
        request_id=request_id,
        metadata={"view": "course_funnel", "course": code, **_range_meta(window)},
    ) as reader:
        await _course_title(reader, code)
        counts = await repo.step_counts(
            reader,
            code=code,
            start_at=window.start_at,
            end_at=window.end_at,
            open_since=_open_since(now),
        )
    return CourseFunnel(
        code=code,
        window=_window_out(window, now),
        viewed=counts["viewed"],
        checkout_started=counts["checkout_started"],
        checkout_abandoned=counts["checkout_abandoned"],
        bought=counts["bought"],
    )


async def list_course_funnel_people(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    code: str,
    stage: FunnelStage,
    start: date | None,
    end: date | None,
    query: str | None,
    sort: str,
    order: SortOrder | None,
    cursor: str | None,
    limit: int | None,
    request_id: str | None = None,
) -> CourseFunnelPeoplePage:
    now = datetime.now(UTC)
    window = _window(start, end, now)
    size = clamp_limit(limit)
    sorting = ordering(repo.COURSE_FUNNEL_SORTS, sort=sort, order=order, cursor=cursor)
    person = _person(ctx, query)
    async with _reveal(
        session,
        ctx,
        action=AuditAction.ADMIN_BYPASS_SESSION_OPENED,
        target_type="course",
        target_id=code,
        request_id=request_id,
        metadata={
            "view": "course_funnel_people",
            "course": code,
            "stage": stage,
            **_range_meta(window),
            **person.audit(),
            **_sorted(sort, order),
        },
    ) as reader:
        await _course_title(reader, code)
        rows = await repo.step_people(
            reader,
            code=code,
            stage=stage,
            start_at=window.start_at,
            end_at=window.end_at,
            open_since=_open_since(now),
            person=person,
            ordering=sorting,
            limit=size,
        )
    return CourseFunnelPeoplePage(
        items=[
            CourseFunnelPerson(
                user_id=row["id"],
                full_name=row["full_name"],
                email_masked=mask_email(row["email"]),
                phone_masked=mask_phone(row["phone"]),
                at=row["at"],
                bought=row["bought"],
                last_nudge_at=row["last_nudge_at"],
            )
            for row in rows
        ],
        next_cursor=sorting.next_cursor(rows, size),
    )
