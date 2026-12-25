"""Delivery decisions shared by dispatch, fallback, campaign and phone workers."""

from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

CONSENTS = ("jobs-v2", "jobs-v3")


def expanded(opts: dict[str, Any]) -> bool:
    return opts.get("consent_version") == "jobs-v3"


PUSH_DELAY = {
    "STAGE_SHORTLISTED": 5,
    "INTERVIEW_BOOKED": 0,
    "INTERVIEW_INVITATION": 0,
    "HIRE_PROPOSED": 0,
    "ASSESSMENT_INVITATION": 0,
    "SHORTLIST_INVITED": 0,
    "EMPLOYER_MESSAGE": 2,
    "SUPPORT_REPLIED": 2,
    "DISPUTE_ANSWERED": 0,
    "INTERVIEW_FEEDBACK_READY": 0,
    "PROFILE_INCOMPLETE": 1440,
    "DAILY_REMINDER": 0,
    "COURSE_CONTINUE": 0,
    "COURSE_FINISH_CHECKOUT": 0,
    "COURSE_VIEWED": 0,
}
FALLBACK_HOURS = {
    "SUPPORT_REPLIED": 4,
    "EMPLOYER_MESSAGE": 4,
    "SHORTLIST_INVITED": 12,
    "ASSESSMENT_INVITATION": 12,
    "DISPUTE_ANSWERED": 24,
}
URGENT = {"INTERVIEW_BOOKED", "INTERVIEW_INVITATION", "HIRE_PROPOSED", "INTERVIEW_ALARM"}
#: What a phone gets only from someone who agreed to promotions. The two share
#: that yes, the daily room, the spacing and the switch. They are apart because
#: a course reminder is also an inbox message, which is not a promotion's result.
PROMOTIONS = ("marketing", "courses")
#: What reaches a phone only after the student's one yes: offers, and reminders
#: nobody asked for. Everything else is part of the service and has no switch in
#: BharatPath (client, 2026-12-23).
ASKED_FIRST = (*PROMOTIONS, "profile", "streak")


def topic(code: str) -> str:
    if code == "SUPPORT_ESCALATION":
        return "service"
    if code in (
        "DAILY_REMINDER",
        "PROFILE_INCOMPLETE",
        "INTERVIEW_FEEDBACK_READY",
        "INTERVIEW_ALARM",
    ):
        return {
            "DAILY_REMINDER": "streak",
            "PROFILE_INCOMPLETE": "profile",
            "INTERVIEW_FEEDBACK_READY": "results",
            "INTERVIEW_ALARM": "alarm",
        }[code]
    if code.startswith("COURSE_"):
        return "courses"
    if code.startswith(("PAYMENT", "ACCESS", "PRE_DEBIT", "MANUAL_")):
        return "billing"
    if code.startswith(("SUPPORT", "DISPUTE")):
        return "support"
    if code.startswith(("TEAM", "KYB", "COLLEGE", "EXPORT", "ADMIN_SERVICE")):
        return "service"
    if code == "EMPLOYER_MESSAGE":
        return "messages"
    return "hiring"


def local_time(now: datetime, opts: dict[str, Any]) -> datetime:
    try:
        return now.astimezone(ZoneInfo(opts.get("timezone", "Asia/Kolkata")))
    except (KeyError, ValueError):
        from app.modules.notifications.domain import IST

        return now.astimezone(IST)


def quiet(now: datetime, opts: dict[str, Any]) -> bool:
    h = local_time(now, opts).hour
    return h >= int(opts.get("quiet_start", 21)) or h < int(opts.get("quiet_end", 9))


def permitted(opts: dict[str, Any], name: str) -> bool:
    return name not in ASKED_FIRST or bool(
        opts.get("marketing") and opts.get("consent_version") in CONSENTS
    )


def timing(
    code: str, now: datetime, payload: dict[str, Any], opts: dict[str, Any], reachable: bool
) -> dict[str, Any]:
    name = topic(code)
    urgent = code in URGENT or (code.startswith("ASSESSMENT") and bool(payload.get("has_time")))
    due = PUSH_DELAY.get(code)
    if (
        code in ("PAYMENT_FAILED", "MANUAL_RENEWAL")
        and payload.get("access_until")
        and now < datetime.fromisoformat(payload["access_until"]) <= now + timedelta(days=1)
    ):
        due = 0
    if not permitted(opts, name):
        due = None
    delay = FALLBACK_HOURS.get(code)
    policy = {"topic": name, "urgent": urgent, "fallback": bool(delay)}
    return {
        "policy": policy,
        "push_after": now + timedelta(minutes=due) if due is not None else None,
        "email_after": (now + timedelta(hours=delay) if reachable else now + timedelta(minutes=15))
        if delay
        else None,
        "expires_at": now + timedelta(hours=48 if code == "PROFILE_INCOMPLETE" or delay else 24),
    }
