"""Every limit is in one table, and the table keeps its promises.

The plan asks for rate limits per user, per tenant and per IP, **tightest on OTP
and the threshold preview**. The last clause is the one that erodes: somebody
adds a limit for a new route, picks a small number, and the two limits that
guard money and a score quietly stop being the tightest -- which matters only
because they were set tight on purpose.
"""

from __future__ import annotations

from app.core.ratelimit import Scope, policies
from app.modules.college.domain import LINK_ATTEMPTS_PER_IP_PER_HOUR
from app.settings import Settings


def test_otp_and_the_threshold_preview_are_the_tightest_limits() -> None:
    table = policies(Settings())
    # A model call whose cost is the risk, not a leak, intentionally shares the
    # strict tier: a signed-in candidate comparing two saved resumes (10 an
    # hour; a handful is all anyone needs). Adding a name here cannot loosen
    # the bar: it is the loosest limit in the set (30 an hour today), and this
    # one sits under it.
    guarded = {
        "otp.phone",
        "otp.ip",
        "jobs.threshold_preview",
        "resume.compare_ai",
        # Model calls again, and a person past either simply carries on
        # without (2026-12-28).
        "resume.points",
        "resume.polish",
    }
    loosest_guarded = max(table[name].per_hour for name in guarded)
    tighter = sorted(
        name
        for name, policy in table.items()
        if name not in guarded and policy.per_hour <= loosest_guarded
    )
    assert not tighter, (
        f"{tighter} are as tight as OTP or the threshold preview. If that is deliberate, "
        "say so here; if not, loosen them."
    )


def test_a_college_hall_on_one_connection_can_sign_up_together() -> None:
    """Hundreds of students, or of one mobile network's customers, share an
    address. Each reads one CV and types one referral code in the same hour."""
    hall = 300
    assert policies(Settings())["resume.preview"].per_hour >= hall
    assert hall <= LINK_ATTEMPTS_PER_IP_PER_HOUR


def test_reading_a_cv_has_a_ceiling_nobody_honest_will_meet() -> None:
    """Pastes, uploads and edits are unlimited by design; each is also a paid
    model call, so a script must run into something."""
    policy = policies(Settings())["resume.read"]
    assert policy.scope is Scope.USER
    assert 40 <= policy.per_hour <= 100


def test_what_writes_draws_uploads_or_invites_has_a_ceiling() -> None:
    """Routes that had none until 2026-12-24. The numbers are set where a person
    doing the real thing never meets them."""
    table = policies(Settings())
    limits = {
        name: (table[name].scope, table[name].limit, table[name].window_seconds)
        for name in (
            "team.invite",
            "uploads.link",
            "resume.write",
            "resume.render",
            "interview.question",
        )
    }
    assert limits == {
        "team.invite": (Scope.TENANT, 40, 3600),
        "uploads.link": (Scope.USER, 120, 3600),
        "resume.write": (Scope.USER, 120, 3600),
        "resume.render": (Scope.USER, 60, 60),
        "interview.question": (Scope.USER, 60, 3600),
    }


def test_all_three_scopes_the_plan_names_are_limited() -> None:
    scopes = {policy.scope for policy in policies(Settings()).values()}
    assert {Scope.USER, Scope.TENANT, Scope.IP} <= scopes


def test_only_the_global_tier_fails_open() -> None:
    for name, policy in policies(Settings()).items():
        assert policy.fail_open is name.startswith("global."), (
            f"{name}: a specific limit guards money or a leak and must fail closed; "
            "a global one must not take the API down with Redis"
        )


def test_a_tenant_shares_more_than_a_user_gets() -> None:
    table = policies(Settings())
    assert table["global.tenant"].limit > table["global.user"].limit
