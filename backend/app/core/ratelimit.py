"""Fixed-window throttles in Redis, and the one table that names them all.

Deliberately coarse. This is not the primary abuse control for phone OTP (off
unless `AUTH_PHONE_OTP_ENABLED`) -- Twilio Verify owns code generation, expiry,
resend limits and carrier-level fraud detection, and it is much better at that
than we would be. Ours is the outer
throttle: Twilio's limits protect Twilio's spend, and this protects against
someone walking the phone-number space at our expense (docs/plan.md 5.8).

A fixed window, not a sliding one, on purpose. A sliding window costs a sorted
set per subject and a cleanup pass; a fixed window costs one INCR. The
worst-case leak -- twice the limit across a window boundary -- is irrelevant at
"5 OTP starts per phone per hour" and would matter only if this were the real
control, which it is not.

**Every limit on the platform is in `policies()`.** Three scopes, as the plan
asks -- per user, per tenant, per IP -- in two tiers:

  * **Global limits** apply to every request. Per IP in middleware, before
    authentication, so an unauthenticated flood never reaches a token check;
    per user and per tenant in `current_user`, once identity is resolved, so a
    whole organisation's staff share one budget and cannot multiply it by
    signing in more recruiters. These **fail open**: they are a guard against
    a runaway client, and a Redis blip that took the whole API down with it
    would be a worse outage than the one it guards against.
  * **Specific limits** sit on the routes where a request costs money or
    leaks something. These **fail closed**, because an unenforced throttle in
    front of a paid SMS gateway degrades to somebody else's bill, and an
    unenforced threshold preview degrades to an employer learning a score.

**The tightest limits are OTP and the threshold preview**, as the plan
requires, and `tests/unit/test_rate_limit_policies.py` holds them there: no
other policy may be as tight per hour. A new limit that is tighter than either
is either a mistake or a decision, and the test makes somebody say which.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Final

from app.core.cache import get_redis
from app.core.errors import RateLimitedError
from app.core.logging import get_logger
from app.settings import Settings, get_settings

logger = get_logger(__name__)


class Scope(StrEnum):
    USER = "user"
    TENANT = "tenant"
    IP = "ip"
    #: A phone number, before there is a user to attach it to.
    PHONE = "phone"


@dataclass(frozen=True, slots=True)
class Policy:
    bucket: str
    scope: Scope
    limit: int
    window_seconds: int
    #: Global limits only. See the module docstring for why the two tiers
    #: fail in opposite directions.
    fail_open: bool = False

    @property
    def per_hour(self) -> float:
        return self.limit * 3600 / self.window_seconds


#: Limits whose numbers are fixed in code. The threshold preview's is here
#: rather than in `jobs` because a limit is only comparable with the others --
#: and only testable as "the tightest" -- if they all live in one table.
STATIC_POLICIES: Final[Mapping[str, Policy]] = {
    # Reading a CV before there is an account, so by address -- and a college
    # hall or a mobile network is one address for hundreds of people. A cost
    # control: each is a model call of about 0.2 rupees.
    "resume.preview": Policy("resume:preview", Scope.IP, 300, 3600),
    "referrals.track": Policy("referrals:track", Scope.IP, 1000, 3600),
    # A signed-in person typing a friend's code, so nobody can go through codes.
    "referrals.claim": Policy("referrals:claim", Scope.USER, 60, 3600),
    # The same reading once there is an account: a paste, an upload or an edit
    # (2026-12-22). They stay unlimited for a person, who needs a handful; this
    # stops a script from running up the bill with one free account.
    "resume.read": Policy("resume:read", Scope.USER, 60, 3600),
    # Shared across the organisation: the risk is the organisation learning a
    # score by bisection, not one person asking too often.
    "jobs.threshold_preview": Policy("jobs:threshold_preview", Scope.TENANT, 30, 3600),
    # An export is the most expensive read on the platform, and a deletion the
    # most consequential write. The real guard is one open request of each
    # kind per person (`uq_dsr_one_open_per_type`); this bounds polling the
    # download link and hammering the 409. Deliberately looser than OTP and
    # the threshold preview, which must stay the tightest limits we have.
    "privacy.request": Policy("privacy:request", Scope.USER, 60, 3600),
    # A college aggregate is already floored and suppressed, so this is not a
    # leak control -- it is a cost control: an
    # overview is several joins over every consenting student, and a dashboard
    # left open in a tab should not run them continuously. Per organisation,
    # because a college's staff share the dashboard.
    "analytics.read": Policy("analytics:read", Scope.TENANT, 120, 3600),
    # Trying a discount code, at preview or checkout (2026-09-18). Per person,
    # because the risk is one account walking the code space; a real payer
    # types a code a handful of times. Looser than OTP and the threshold
    # preview, which must stay the tightest.
    "billing.discount_code": Policy("billing:discount_code", Scope.USER, 40, 3600),
    # The search filter panel and its typeahead (2026-09-24). A cost control,
    # not a leak control: the catalogue is the same for every employer and
    # holds nobody. Per person, per minute, generous enough for typing with a
    # debounce -- and kept off `discovery:search`, so filling in the panel
    # never spends the organisation's search pages.
    "discovery.filters": Policy("discovery:filters", Scope.USER, 120, 60),
    # A search in the employer's own words (2026-12-23). Per organisation, and a
    # cost control: each new request or refinement is a paid model call. Running
    # a saved search again asks no model and counts as a search page instead.
    "discovery.ai_search": Policy("discovery:ai", Scope.TENANT, 60, 3600),
    # An employer writing to applicants (2026-09-29). Per organisation, and a
    # spam control rather than a leak control: each message is an email in a
    # candidate's inbox. One candidate is protected separately, by a daily
    # cap per application (`applications.domain`).
    "applications.message": Policy("applications:message", Scope.TENANT, 300, 3600),
    # An employer inviting candidates from search to a job (2026-10-05). Per
    # organisation, a spam control: each invitation is an email to a person
    # who never applied. The number is ours, not the client's.
    "applications.shortlist_invite": Policy(
        "applications:shortlist_invite", Scope.TENANT, 60, 3600
    ),
    # A message to the candidate's job-search chat (2026-10-13). Per person,
    # and a cost control: every message is a paid model call. A real
    # conversation is a few dozen messages; this stops a script, not a
    # person. The number is ours, not the client's.
    "assistant.message": Policy("assistant:message", Scope.USER, 120, 3600),
    # Asking which of two saved resumes reads stronger. Per person, and a cost
    # control: every comparison is a paid model call. A candidate weighing their
    # versions makes a handful an hour; this is deliberately in the strict
    # tier with `resume.preview` (see `test_rate_limit_policies`).
    "resume.compare_ai": Policy("resume:compare_ai", Scope.USER, 10, 3600),
    # The resume builder's live preview (2026-10-13). Per person, per minute,
    # and a cost control: each call draws the resume on a CPU the API shares.
    # Generous enough for an editor that previews a moment after typing
    # stops; a client calling on every keystroke will meet it.
    "resume_builder.preview": Policy("resume_builder:preview", Scope.USER, 60, 60),
    # Downloading the resume and making it the candidate's own: each draws a
    # PDF, and a push writes a version and an S3 object. Per person; nobody
    # needs more than a handful an hour. Looser than OTP and the threshold
    # preview, which must stay the tightest.
    "resume_builder.export": Policy("resume_builder:export", Scope.USER, 60, 3600),
    # Three points on a typed resume (2026-12-28). Per person, a cost control:
    # each is one model call. Past it the answer is "not available right now",
    # never an error.
    "resume.points": Policy("resume:points", Scope.USER, 10, 3600),
    # A candidate writing to support (2026-11-26). Per person, a spam
    # control: every message lands in a person's queue. A real conversation
    # is a handful of messages an hour. Looser than OTP and the threshold
    # preview, which must stay the tightest.
    "support.message": Policy("support:message", Scope.USER, 40, 3600),
    # Adding somebody to a team (2026-12-24). Per organisation, employers and
    # colleges alike, because each one sends an email to a person who may never
    # have asked for it. A real team is added in one sitting and is far smaller.
    "team.invite": Policy("team:invite", Scope.TENANT, 40, 3600),
    # A link to put a file in our storage (2026-12-24): a CV, a KYB document, a
    # photo or logo, an interview answer, a lesson's video. Per person, and a
    # cost control: each is room we pay for, and a person needs a handful.
    "uploads.link": Policy("uploads:link", Scope.USER, 120, 3600),
    # A resume typed by hand and the document route (2026-12-24). Per person,
    # and apart from `resume.read`: each writes a version that is kept for good,
    # but costs no model call, so typing one never uses up the reading.
    "resume.write": Policy("resume:write", Scope.USER, 120, 3600),
    # Drawing a saved CV as a PDF or a picture (2026-12-24). Per person, per
    # minute, and apart from the builder's own preview, so opening an old CV
    # never stops somebody who is editing a new one.
    "resume.render": Policy("resume:render", Scope.USER, 60, 60),
    # Two saved CVs side by side (2026-12-24). No model call, but long texts of
    # the same few words keep the processor busy for a second or two.
    "resume.compare": Policy("resume:compare", Scope.USER, 60, 3600),
    # Starting a mock interview and asking for its next question, together
    # (2026-12-24). Per person, and a cost control: both are paid model calls,
    # and the second hears the answer first. An interview needs six; coming
    # back to an open one is counted here too, and so is the next question of an
    # employer's interview.
    "interview.question": Policy("interview:question", Scope.USER, 60, 3600),
}


def policies(settings: Settings | None = None) -> dict[str, Policy]:
    """Every rate limit on the platform, by name."""
    settings = settings or get_settings()
    return {
        **STATIC_POLICIES,
        "otp.phone": Policy("otp:phone", Scope.PHONE, settings.otp_start_per_phone_per_hour, 3600),
        "otp.ip": Policy("otp:ip", Scope.IP, settings.otp_start_per_ip_per_hour, 3600),
        "global.ip": Policy(
            "global:ip", Scope.IP, settings.rate_limit_per_ip_per_minute, 60, fail_open=True
        ),
        "global.user": Policy(
            "global:user", Scope.USER, settings.rate_limit_per_user_per_minute, 60, fail_open=True
        ),
        "global.tenant": Policy(
            "global:tenant",
            Scope.TENANT,
            settings.rate_limit_per_tenant_per_minute,
            60,
            fail_open=True,
        ),
    }


async def hit(
    *,
    bucket: str,
    subject: str,
    limit: int,
    window_seconds: int,
    fail_open: bool = False,
) -> int:
    """Count one request against `subject`, or raise `RateLimitedError`.

    Returns the count after this request, so a caller can log how close to the
    limit a client is running.

    **Fails closed by default.** If Redis is unreachable this raises rather
    than allowing the request. That is the opposite of the membership cache,
    and the asymmetry is deliberate: a missing membership entry degrades to a
    slower correct answer, whereas an unenforced throttle in front of a paid
    SMS gateway degrades to somebody else's bill. `fail_open` exists for the
    global tier only.
    """
    key = f"ratelimit:{bucket}:{subject}"
    try:
        redis = get_redis()
        # Atomic fixed window, including Redis versions without EXPIRE NX. The
        # second number is what is left of the window, in whole seconds.
        count, left = await redis.eval(
            "local n=redis.call('INCR',KEYS[1]); local left=redis.call('PTTL',KEYS[1]); "
            "if left<0 then redis.call('EXPIRE',KEYS[1],ARGV[1]); left=ARGV[1]*1000; end; "
            "return {n,math.ceil(left/1000)}",
            1,
            key,
            window_seconds,
        )
    except RateLimitedError:
        raise
    except Exception as exc:
        logger.error("ratelimit_backend_unavailable", bucket=bucket, fail_open=fail_open)
        if fail_open:
            return 0
        raise RateLimitedError(code="rate_limit_unavailable") from exc

    if count > limit:
        logger.warning("rate_limited", bucket=bucket, count=count, limit=limit)
        raise RateLimitedError(params={"retry_after_seconds": max(1, left)})
    return int(count)


async def enforce(name: str, *, subject: str, settings: Settings | None = None) -> int:
    """Apply the named policy to one subject."""
    policy = policies(settings)[name]
    return await hit(
        bucket=policy.bucket,
        subject=subject,
        limit=policy.limit,
        window_seconds=policy.window_seconds,
        fail_open=policy.fail_open,
    )
