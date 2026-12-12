"""Compose the student feed from marketplace jobs and company listings."""

from itertools import zip_longest
from uuid import UUID

from pydantic import ValidationError as PydanticError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ValidationError
from app.core.pagination import Page, decode_cursor, encode_cursor
from app.core.schemas import ApiSchema
from app.core.tenant import TenantContext
from app.modules.jobs import service as jobs
from app.modules.jobs.schemas import BoardJobSummary

from .schemas import JobSummary
from .service import public_jobs

FeedJob = BoardJobSummary | JobSummary


class FeedCursor(ApiSchema):
    marketplace: str | None = None
    external: UUID | None = None
    marketplace_done: bool = False
    external_done: bool = False
    external_turn: bool = False


async def candidate_feed(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    cursor: str | None,
    limit: int,
    query: str | None = None,
    location: str | None = None,
    work_mode: str | None = None,
    skill: str | None = None,
    min_salary_minor: int | None = None,
    eligible_only: bool = False,
) -> Page[FeedJob]:
    try:
        state = FeedCursor.model_validate(decode_cursor(cursor)) if cursor else FeedCursor()
    except PydanticError as exc:
        raise ValidationError(code="invalid_cursor") from exc

    marketplace: list[BoardJobSummary] = []
    external: list[JobSummary] = []
    if eligible_only:
        state.external_done = True

    async def load_external(size: int) -> None:
        if not size or state.external_done:
            return
        page = await public_jobs(
            session,
            size,
            state.external,
            (query or "").strip(),
            (location or "").strip(),
            work_mode=work_mode,
            skill=(skill or "").strip(),
            min_salary_minor=min_salary_minor,
        )
        external.extend(page.items)
        state.external = page.next_cursor
        state.external_done = page.next_cursor is None

    if state.marketplace_done:
        await load_external(limit)
    elif limit > 1:
        await load_external(max(1, limit // 4))
    elif state.external_turn:
        await load_external(1)

    if len(external) < limit and not state.marketplace_done:
        board = await jobs.search_board(
            session,
            ctx=ctx,
            query=query,
            location=location,
            work_mode=work_mode,
            skill=skill,
            min_salary_minor=min_salary_minor,
            eligible_only=eligible_only,
            cursor=state.marketplace,
            limit=limit - len(external),
        )
        marketplace = board.items
        state.marketplace = board.next_cursor
        state.marketplace_done = board.next_cursor is None
    await load_external(limit - len(marketplace) - len(external))
    state.external_turn = bool(marketplace)
    combined = [
        listing
        for pair in zip_longest(marketplace, external)
        for listing in pair
        if listing is not None
    ]
    next_cursor = (
        None
        if state.marketplace_done and state.external_done
        else encode_cursor(state.model_dump(mode="json"))
    )
    return Page[FeedJob](items=combined, next_cursor=next_cursor)
