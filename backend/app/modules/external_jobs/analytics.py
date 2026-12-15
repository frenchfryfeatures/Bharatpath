"""Read aggregate click counts without exposing individual visitors."""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import ExternalJob, ExternalJobClick, ExternalSource
from .schemas import ClickAnalytics, ClickDay, ClickListing, ClickSurface, ClickSurfaceTotal

IST = ZoneInfo("Asia/Kolkata")


def click_day() -> date:
    return datetime.now(IST).date()


async def summarize_clicks(
    session: AsyncSession, days: int, surface: ClickSurface | None
) -> ClickAnalytics:
    end = click_day()
    start = end - timedelta(days=days - 1)
    scope: list[ColumnElement[bool]] = [ExternalJobClick.day.between(start, end)]
    clicks = func.sum(ExternalJobClick.clicks).label("clicks")
    surface_rows = (
        await session.execute(
            select(ExternalJobClick.surface, clicks)
            .where(*scope)
            .group_by(ExternalJobClick.surface)
            .order_by(ExternalJobClick.surface)
        )
    ).all()
    if surface is not None:
        scope.append(ExternalJobClick.surface == surface)

    days_with_clicks = dict(
        (
            await session.execute(
                select(ExternalJobClick.day, clicks).where(*scope).group_by(ExternalJobClick.day)
            )
        )
        .tuples()
        .all()
    )
    top_rows = (
        await session.execute(
            select(
                ExternalJob.id,
                ExternalJob.title,
                ExternalSource.config["company"].astext,
                clicks,
            )
            .join(ExternalJob, ExternalJob.id == ExternalJobClick.job_id)
            .join(ExternalSource, ExternalSource.id == ExternalJob.source_id)
            .where(*scope)
            .group_by(ExternalJob.id, ExternalSource.id)
            .order_by(clicks.desc(), ExternalJob.title, ExternalJob.id)
            .limit(10)
        )
    ).all()
    listings = await session.scalar(
        select(func.count(func.distinct(ExternalJobClick.job_id))).where(*scope)
    )
    daily = [
        ClickDay(day=day, clicks=days_with_clicks.get(day, 0))
        for day in (start + timedelta(days=index) for index in range(days))
    ]
    return ClickAnalytics(
        start=start,
        end=end,
        total_clicks=sum(point.clicks for point in daily),
        clicked_listings=listings or 0,
        daily=daily,
        by_surface=[ClickSurfaceTotal(surface=row[0], clicks=row[1]) for row in surface_rows],
        top_listings=[
            ClickListing(id=row[0], title=row[1], company=row[2], clicks=row[3]) for row in top_rows
        ],
    )
