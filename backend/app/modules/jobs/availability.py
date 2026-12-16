"""Translate an optional candidate start date into days from today in India."""

from datetime import date, datetime, timedelta, timezone

from app.modules.jobs.domain import NOTICE_DAYS


def availability_days(available_from: str | None, notice: str) -> int | None:

    if available_from:
        try:
            today = datetime.now(timezone(timedelta(hours=5, minutes=30))).date()
            return max(0, (date.fromisoformat(available_from) - today).days)
        except (TypeError, ValueError):
            pass
    return NOTICE_DAYS.get(notice)
