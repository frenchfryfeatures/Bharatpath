"""Shared fixtures.

Integration tests use a real Postgres via docker-compose (locally) or the CI
service container. Never SQLite: RLS, JSONB, partial indexes and `SET LOCAL`
all behave differently there, and those are exactly what the tests exercise.
"""

from __future__ import annotations

import json
import os
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

os.environ.setdefault(
    "DATABASE_URL", "postgresql+asyncpg://bharatpath:bharatpath@localhost:5432/bharatpath"
)
os.environ.setdefault("REDIS_URL", "redis://localhost:6379/0")
os.environ.setdefault("ENVIRONMENT", "local")

# The test suite authenticates for real. Cognito cannot be reached from a test
# runner, so the local provider issues and verifies genuine RS256 tokens
# through the same code path -- see app/core/auth/local.py for why this is a
# substitute rather than a stub, and for the three mechanisms that keep it out
# of a deployed environment.
os.environ.setdefault("AUTH_ALLOW_LOCAL_TOKENS", "true")

# No gateway exists. The stub signs callbacks with a real HMAC, so the suite
# exercises verification rather than skipping it; Settings refuses it outside
# local and dev.
os.environ.setdefault("PAYMENTS_PROVIDER", "stub")
# One test "IP" makes more requests a minute than any person could. The
# global tier is switched on by `tests/integration/test_rate_limits.py`.
os.environ.setdefault("RATE_LIMIT_GLOBAL_ENABLED", "false")
# No test may call a model or a speech service, whatever a developer's .env
# switches on for the running API. Assigned, not defaulted, for that reason;
# tests that need a provider pass one explicitly or fake its transport.
os.environ["SCORING_EXTRACTION_ENABLED"] = "false"
os.environ["INTERVIEW_EVALUATION_PROVIDER"] = "none"
os.environ["INTERVIEW_TRANSCRIPTION_PROVIDER"] = "none"
os.environ["INTERVIEW_QUESTION_SPEECH_PROVIDER"] = "none"
os.environ["INTERVIEW_VISION_PROVIDER"] = "none"
# Interview questions come from the `fake_question_writer` fixture below.
os.environ["INTERVIEW_QUESTION_PROVIDER"] = "none"
# Nor the chat assistant: `none` answers 503. A test that needs answers puts
# `tests/fake_planner.KeywordPlanner` in itself.
os.environ["ASSISTANT_PROVIDER"] = "none"
os.environ["OPENAI_API_KEY"] = ""
os.environ["SARVAM_API_KEY"] = ""
# Presigning a URL is local signing, never a request, but botocore still
# refuses without some credential. A reused test database holds photo rows
# from earlier runs, and an admin list that walks every candidate presigns
# them: with no AWS profile on the machine that was a NoCredentialsError,
# order-dependent and absent in CI's fresh database. Dummy keys are enough.
os.environ.setdefault("AWS_ACCESS_KEY_ID", "testing")
os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "testing")
# A route that queues a task publishes it for real. With no broker set the
# default is SQS, so CI reached AWS with the dummy keys above and failed.
os.environ.setdefault("CELERY_BROKER_URL", "memory://")

# Complete `Base.metadata` for every test, not just the ones that happen to
# build the app. A test that imports one module's models alone cannot resolve
# a foreign key into another module's table, and the failure
# (`NoReferencedTableError`) points at SQLAlchemy rather than at the missing
# import. See app/core/metadata.py.
from app.core.metadata import load_all_models

load_all_models()


@pytest.fixture(scope="session")
def app():
    from app.main import create_app

    return create_app()


@pytest.fixture
async def client(app) -> AsyncIterator[object]:
    from httpx import ASGITransport, AsyncClient

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


def _seed_url() -> str:
    """The connection used to create test data.

    **The migrator role.** Seeding needs two powers at once:

      * write access -- the admin role has BYPASSRLS but is SELECT-only by
        design, because a role that can cross every tenant boundary AND write
        is the most dangerous credential in the system;
      * BYPASSRLS -- tenant-scoped tables carry FORCE ROW LEVEL SECURITY, so
        the policy applies even to the table owner, and a fixture seeding two
        different tenants has no single `app.tenant_id` it could set.

    Only the migrator has both. This is the same capability a data migration
    needs when it backfills a tenant-scoped column, so if this breaks, real
    migrations are broken too.

    Seeding with bypass and then READING through the app role is also
    production's shape: privileged writes, tenant-scoped reads.
    """
    return (
        os.getenv("DATABASE_URL_MIGRATOR")
        or os.getenv("DATABASE_ADMIN_URL")
        or os.getenv("DATABASE_URL", "")
    )


async def delete_test_user(session: AsyncSession, user_id: uuid.UUID) -> None:
    """Remove the auto-issued invite before deleting a fixture's user as the migrator."""
    params = {"u": str(user_id)}
    await session.execute(text("DELETE FROM personal_codes WHERE user_id = :u"), params)
    await session.execute(text("DELETE FROM users WHERE id = :u"), params)


async def delete_test_subject(session: AsyncSession, subject: str) -> None:
    user_id = await session.scalar(
        text("SELECT id FROM users WHERE cognito_sub = :s"), {"s": subject}
    )
    if user_id is not None:
        await delete_test_user(session, user_id)


_TEST_ENGINES: list[AsyncEngine] = []


def sessions(url: str) -> async_sessionmaker[AsyncSession]:
    """A session factory on its own engine. The engine is remembered so the
    autouse `_dispose_process_clients` closes it when the test ends: left to
    garbage collection its pooled asyncpg connections are terminated whenever
    the collector gets to them, which can be inside a later test's event loop
    (Windows' proactor loop then fails that test with WinError 995)."""
    engine = create_async_engine(url)
    _TEST_ENGINES.append(engine)
    return async_sessionmaker(engine, expire_on_commit=False)


@asynccontextmanager
async def config_row(key: str, value: object) -> AsyncIterator[int]:
    """A `config_values` row for the length of a test; yields its version.

    Config rows are global, so it takes the next version (version 1 belongs to
    `seed_config.py` wherever that has run) and deletes the row afterwards.
    Effective since 2020, so a test may simulate any day it likes."""
    factory = sessions(_seed_url())
    async with factory() as session, session.begin():
        version = await session.scalar(
            text(
                "INSERT INTO config_values (id, key, value, version, effective_from) "
                "SELECT gen_random_uuid(), CAST(:k AS varchar), CAST(:v AS jsonb), "
                "coalesce(max(version), 0) + 1, timestamptz '2020-01-01' "
                "FROM config_values WHERE key = :k RETURNING version"
            ),
            {"k": key, "v": json.dumps(value)},
        )
    assert version is not None
    try:
        yield int(version)
    finally:
        async with factory() as session, session.begin():
            await session.execute(
                text("DELETE FROM config_values WHERE key = :k AND version = :n"),
                {"k": key, "n": version},
            )


async def age_resume_confirmations(user_id: uuid.UUID | str, *, days: int = 400) -> None:
    """Move every confirmation this candidate made `days` into the past, as
    the migrator, so a test may confirm again without waiting out
    `resume.scoring_interval`. Order among them is kept, so "current" (the
    newest confirmation) is unchanged."""
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE resume_versions "
                "SET confirmed_at = confirmed_at - make_interval(days => :d) "
                "WHERE user_id = :u AND confirmed_at IS NOT NULL"
            ),
            {"u": str(user_id), "d": days},
        )


async def subscribe_tenant(tenant_id: uuid.UUID | str, *, lapsed: bool = False) -> uuid.UUID:
    """An employer subscription for `tenant_id`, seeded as the migrator.

    Employer actions need an active one (R15), and so does opening a profile:
    for an employer the subscription IS the access window (R14). `lapsed`
    seeds a period that ended ten days ago. Returns the subscription id, so a
    test can end the window mid-session.
    """
    from datetime import UTC, datetime, timedelta

    now = datetime.now(UTC)
    start, end = (
        (now - timedelta(days=40), now - timedelta(days=10))
        if lapsed
        else (now - timedelta(days=1), now + timedelta(days=29))
    )
    plan_id, subscription_id = uuid.uuid4(), uuid.uuid4()
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "INSERT INTO plans (id, audience, code, period, price_minor, entitlements, "
                "active, version) VALUES (:p, 'EMPLOYER', :c, 'MONTHLY', 999900, "
                "'{}'::jsonb, true, 1)"
            ),
            {"p": str(plan_id), "c": f"TEST_EMP_{plan_id.hex[:16]}"},
        )
        await session.execute(
            text(
                "INSERT INTO subscriptions (id, subscriber_type, subscriber_id, plan_id, state, "
                "current_period_start, current_period_end, renews_automatically) "
                "VALUES (:id, 'TENANT', :t, :p, 'ACTIVE', :s, :e, false)"
            ),
            {
                "id": str(subscription_id),
                "t": str(tenant_id),
                "p": str(plan_id),
                "s": start,
                "e": end,
            },
        )
    return subscription_id


@pytest.fixture
async def seeded_tenants() -> AsyncIterator[tuple[uuid.UUID, uuid.UUID]]:
    """Two employer tenants, each with an approved employer and a live job.

    Function-scoped on purpose. A module-scoped async fixture needs its event
    loop scope to match under pytest-asyncio, which is a footgun for no gain
    here - seeding four rows costs microseconds and per-test isolation means
    one failing test cannot leave state that breaks the next.
    """
    engine = create_async_engine(_seed_url())
    factory = async_sessionmaker(engine, expire_on_commit=False)

    tenant_a, tenant_b = uuid.uuid4(), uuid.uuid4()

    async with factory() as session, session.begin():
        for tenant_id, name in ((tenant_a, "Tenant A"), (tenant_b, "Tenant B")):
            await session.execute(
                text(
                    "INSERT INTO tenants (id, type, name, status) "
                    "VALUES (:i, 'EMPLOYER', :n, 'ACTIVE')"
                ),
                {"i": str(tenant_id), "n": name},
            )
            await session.execute(
                text(
                    "INSERT INTO employers (tenant_id, legal_name, kyb_status) "
                    "VALUES (:i, :n, 'APPROVED')"
                ),
                {"i": str(tenant_id), "n": name},
            )
            await session.execute(
                text(
                    "INSERT INTO jobs (id, tenant_id, title, description, "
                    "salary_min_minor, salary_max_minor, status) "
                    "VALUES (gen_random_uuid(), :i, 'Role', 'Desc', "
                    "1000000, 2000000, 'PUBLISHED')"
                ),
                {"i": str(tenant_id)},
            )

    yield tenant_a, tenant_b

    # Children first. `TenantScoped.tenant_id` is ON DELETE RESTRICT on
    # purpose -- a tenant row that could be deleted out from under its jobs
    # and applications would take the audit trail's meaning with it -- so
    # teardown has to unwind in dependency order rather than rely on a
    # cascade that deliberately does not exist.
    ids = [str(tenant_a), str(tenant_b)]
    async with factory() as session, session.begin():
        for table in ("jobs", "employers"):
            await session.execute(
                text(f"DELETE FROM {table} WHERE tenant_id = ANY(:ids)"), {"ids": ids}
            )
        await session.execute(text("DELETE FROM tenants WHERE id = ANY(:ids)"), {"ids": ids})
    await engine.dispose()


@pytest.fixture
async def seeded_candidate() -> AsyncIterator[tuple[uuid.UUID, uuid.UUID]]:
    """One candidate with a confirmed resume version, for score tests."""
    engine = create_async_engine(_seed_url())
    factory = async_sessionmaker(engine, expire_on_commit=False)

    user_id, version_id = uuid.uuid4(), uuid.uuid4()

    async with factory() as session, session.begin():
        await session.execute(
            text(
                "INSERT INTO users (id, pool, phone, status, locale) "
                "VALUES (:u, 'CANDIDATE', :p, 'ACTIVE', 'en')"
            ),
            {"u": str(user_id), "p": f"+9199{uuid.uuid4().int % 10**8:08d}"},
        )
        await session.execute(
            text(
                "INSERT INTO resume_versions (id, user_id, source, parsed, "
                "confirmed_at) VALUES (:v, :u, 'UPLOAD', '{}'::jsonb, now())"
            ),
            {"v": str(version_id), "u": str(user_id)},
        )

    yield user_id, version_id

    async with factory() as session, session.begin():
        await delete_test_user(session, user_id)
    await engine.dispose()


# ---------------------------------------------------------------------------
# Authentication fixtures
# ---------------------------------------------------------------------------
@pytest.fixture(scope="session")
def local_provider():
    """The process-wide local identity provider.

    Session-scoped because the signing key is generated per provider instance:
    a fresh one per test would mint tokens the application's own provider
    cannot verify, and the failure would look like a verification bug.
    """
    from app.core.auth.local import LocalIdentityProvider
    from app.core.auth.provider import get_identity_provider

    provider = get_identity_provider()
    assert isinstance(provider, LocalIdentityProvider), (
        "tests must run against the local identity provider; set AUTH_ALLOW_LOCAL_TOKENS=true"
    )
    return provider


@pytest.fixture
def mint_token(local_provider):
    """Mint a bearer header for an arbitrary identity.

    Returns `(headers, subject)`. Tests that need the resulting user row look
    it up by subject rather than being handed an id, because creating the row
    is itself part of what is under test.
    """

    def _mint(
        pool="CANDIDATE", subject=None, phone=None, email=None, ttl_seconds=None, auth_time=None
    ):
        token, sub = local_provider.issue(
            subject=subject,
            pool=pool,
            phone=phone,
            email=email,
            ttl_seconds=ttl_seconds,
            auth_time=auth_time,
        )
        return {"Authorization": f"Bearer {token}"}, sub

    return _mint


@pytest.fixture
async def business_member() -> AsyncIterator[dict]:
    """A business user with an ACTIVE membership in a fresh employer tenant.

    Yields the ids plus the Cognito subject, so a test can mint a token for
    this identity and get back a fully resolved employer context.
    """
    engine = create_async_engine(_seed_url())
    factory = async_sessionmaker(engine, expire_on_commit=False)

    tenant_id, user_id = uuid.uuid4(), uuid.uuid4()
    subject = f"local-test-{uuid.uuid4()}"

    async with factory() as session, session.begin():
        await session.execute(
            text(
                "INSERT INTO tenants (id, type, name, status) "
                "VALUES (:t, 'EMPLOYER', 'Auth Fixture Co', 'ACTIVE')"
            ),
            {"t": str(tenant_id)},
        )
        await session.execute(
            text(
                "INSERT INTO employers (tenant_id, legal_name, kyb_status) "
                "VALUES (:t, 'Auth Fixture Co', 'APPROVED')"
            ),
            {"t": str(tenant_id)},
        )
        await session.execute(
            text(
                "INSERT INTO users (id, cognito_sub, pool, email, status, locale) "
                "VALUES (:u, :s, 'BUSINESS', :e, 'ACTIVE', 'en')"
            ),
            {"u": str(user_id), "s": subject, "e": f"{uuid.uuid4().hex[:12]}@example.test"},
        )
        await session.execute(
            text(
                "INSERT INTO memberships (id, user_id, tenant_id, role, status) "
                "VALUES (gen_random_uuid(), :u, :t, 'EMPLOYER_OWNER', 'ACTIVE')"
            ),
            {"u": str(user_id), "t": str(tenant_id)},
        )

    # A cached membership from an earlier test using a recycled id would make
    # this fixture's state invisible. Cheap to clear, confusing to debug.
    await _clear_membership_cache(user_id)

    yield {"tenant_id": tenant_id, "user_id": user_id, "subject": subject}

    async with factory() as session, session.begin():
        await session.execute(
            text("DELETE FROM memberships WHERE user_id = :u"), {"u": str(user_id)}
        )
        await delete_test_user(session, user_id)
        await session.execute(
            text("DELETE FROM employers WHERE tenant_id = :t"), {"t": str(tenant_id)}
        )
        await session.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": str(tenant_id)})
    await _clear_membership_cache(user_id)
    await engine.dispose()


async def _clear_membership_cache(user_id: uuid.UUID) -> None:
    from app.core.auth import membership as membership_lookup

    await membership_lookup.invalidate(user_id)


#: How long a test waits for Redis before it says Redis is not there.
REDIS_PATIENCE_SECONDS = 30.0


async def forget_rate_limits() -> None:
    """Every counter a test before this one left in Redis."""
    from app.core.cache import get_redis

    redis = get_redis()
    # The app's own client, only more patient, for this whole test. It gives up
    # after a second, and a busy machine can pause for longer than that: once in
    # several runs a test never started and the whole run failed (2026-12-25).
    redis.connection_pool.connection_kwargs.update(
        socket_connect_timeout=REDIS_PATIENCE_SECONDS, socket_timeout=REDIS_PATIENCE_SECONDS
    )
    keys = [key async for key in redis.scan_iter("ratelimit:*")]
    if keys:
        await redis.delete(*keys)


@pytest.fixture(autouse=True)
async def _dispose_process_clients() -> AsyncIterator[None]:
    """Close the process-wide Redis client after every test.

    `app.core.cache.get_redis()` memoises one client for the process, which is
    right in production -- there is one event loop for the life of the service,
    and the pool should be shared. Under pytest-asyncio each test gets its own
    event loop, so a client created in one test holds connections bound to a
    loop that is closed by the time the next test runs. The symptom is
    bewildering: tests pass individually and fail in a suite, and the error
    surfaces as `RuntimeError: Event loop is closed` inside whatever happened
    to touch Redis first -- which the rate limiter then reports as
    `ratelimit_backend_unavailable`, blaming the wrong component entirely.

    The database engines have the same shape and the same problem -- asyncpg
    connections pooled on one loop, closed on the next, surfacing as
    `RuntimeError: Event loop is closed` from deep inside connection teardown.

    Disposing here is exactly what `lifespan` does on shutdown, so this is the
    production teardown path running per test rather than a test-only hack.

    Rate-limit counters are cleared on the way in for a different reason.
    Every test drives the app through the same ASGI transport, so they all
    share one client address and therefore one `ratelimit:otp:ip` counter,
    which survives in Redis for the length of its window. Nothing resets it
    between tests, so a long enough run eventually trips the per-IP limit and
    the failure lands on whichever test happens to be running -- typically one
    asserting something else entirely, and always passing when run alone.
    Clearing at setup rather than teardown means a test that fails midway
    still cannot poison the next one.
    """
    await forget_rate_limits()

    yield

    from app.core.cache import dispose_redis
    from app.core.db import dispose_engines

    await dispose_redis()
    await dispose_engines()
    while _TEST_ENGINES:
        await _TEST_ENGINES.pop().dispose()


@pytest.fixture(autouse=True)
def fake_question_writer(monkeypatch: pytest.MonkeyPatch) -> Any:
    """An interview started in a test is asked by `tests/fake_interview`. The
    product has no stand-in to switch on, so without this none would start."""
    from app.modules.ai_interviews import taking
    from app.modules.interview import service
    from tests.fake_interview import FakeQuestionWriter

    fake = FakeQuestionWriter()
    monkeypatch.setattr(service, "get_question_provider", lambda: fake)
    monkeypatch.setattr(taking, "get_employer_question_provider", lambda: fake)
    return fake


@pytest.fixture(autouse=True)
def fake_renderer(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> Any:
    """Every test talks to `tests/fake_renderer.FakeRenderer` instead of the
    `resume-renderer` service, except those marked `renderer`, which need the
    real one (`tests/integration/test_resume_renderer.py`). The fake records
    each request, so a test can say what was sent -- a photo, or none."""
    from app.modules.resume_builder import rendering
    from tests.fake_renderer import FakeRenderer

    if request.node.get_closest_marker("renderer") is not None:
        return None
    fake = FakeRenderer()
    monkeypatch.setattr(rendering, "_post", fake.post)
    return fake


@pytest.fixture(params=[False, True], ids=["legacy", "hybrid"])
def both_ranking_policies(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.settings import get_settings

    monkeypatch.setattr(get_settings(), "job_ranking_v2", request.param)
    monkeypatch.setattr(get_settings(), "job_ranking_events", request.param)
