"""Localized notification copy. A phone alert never interpolates private content."""

from app.core.i18n import DEFAULT_LOCALE, load_bundle

SAFE_KEYS = {
    "EMPLOYER_MESSAGE": "message",
    "ASSESSMENT_INVITATION": "assessment",
    "ASSESSMENT_INVITATION_DEADLINE": "deadline",
    "INTERVIEW_INVITATION": "invitation",
    "KYB_NEEDS_INFO": "changes",
    "KYB_REJECTED": "rejected",
}
TIPS = (
    "JOBS",
    "INTERVIEWS",
    "PROFILE",
    "COURSES",
    "JOBS",
    "PROFILE",
    "JOBS",
    "INTERVIEWS",
    "JOBS",
    "INTERVIEWS",
    "COURSES",
    "PROFILE",
    "JOBS",
    "INTERVIEWS",
    "COURSES",
    "PROFILE",
)


def words(locale: str, key: str) -> str:
    return load_bundle(locale).get(key) or load_bundle(DEFAULT_LOCALE)[key]


def heading(code: str, locale: str) -> str:
    for prefix, key in (
        ("INTERVIEW", "schedule"),
        ("HIRE", "hiring"),
        ("TEAM", "hiring"),
        ("STAGE", "application"),
        ("APPLICATION", "application"),
        ("SHORTLIST", "application"),
        ("ASSESSMENT", "application"),
        ("EMPLOYER", "application"),
        ("EXPIRED", "application"),
        ("KYB", "review"),
        ("COLLEGE", "college"),
        ("SUPPORT", "support"),
        ("DISPUTE", "support"),
        ("PAYMENT", "payment"),
        ("MANDATE", "payment"),
        ("PRE_DEBIT", "payment"),
        ("ACCESS", "access"),
        ("MANUAL", "access"),
        ("EXPORT", "export"),
        ("PROFILE_INCOMPLETE", "profile"),
        ("COURSE_", "course"),
    ):
        if code.startswith(prefix):
            return words(locale, "notice." + key)
    return words(locale, "notice.update")


def marketing(locale: str, index: int, job: bool) -> tuple[str, str, str]:
    if job:
        return words(locale, "notice.role"), words(locale, "notice.job"), "JOB"
    dest = TIPS[index % len(TIPS)]
    return (
        words(locale, "notice." + dest.lower()),
        words(locale, f"notice.tip{index % len(TIPS)}"),
        dest,
    )


def phone(code: str, locale: str) -> tuple[str, str]:
    key = {
        "INTERVIEW_ALARM": "notice.alarm",
        "EMPLOYER_MESSAGE": "notice.message",
        "ASSESSMENT_INVITATION": "notice.assessment",
        "SUPPORT_REPLIED": "in_app.support_replied",
        "PROFILE_INCOMPLETE": "in_app.profile_incomplete",
        "DAILY_REMINDER": "in_app.daily_reminder",
        "INTERVIEW_FEEDBACK_READY": "in_app.interview_feedback_ready",
        "COURSE_CONTINUE": "notice.continueCourse",
        "COURSE_FINISH_CHECKOUT": "notice.courseCheckout",
        "COURSE_VIEWED": "notice.courseViewed",
    }.get(code, "notice.alert")
    return heading(code, locale), words(locale, key)
