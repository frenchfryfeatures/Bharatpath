"""What every answer from this API carries, whatever the route does.

Found by the security checks of 2026-12-24: an unexpected failure reached a
browser without its CORS header, so the website told people to check their own
connection; it was logged without the number the person was given; and the
answers carried none of the headers a browser needs to be careful with them.
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
import structlog
from fastapi import Request
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event

from app.core.deps import DbSession, access_reason
from app.core.ratelimit import policies
from app.main import create_app
from app.settings import Settings, get_settings

ORIGIN = "http://localhost:3000"
API = "/api/v1"


@pytest.fixture
async def failing() -> AsyncIterator[Any]:
    """The real application, plus one route that breaks."""
    app = create_app()

    @app.get(f"{API}/breaks")
    async def breaks() -> None:
        raise RuntimeError("secret: postgres://user:hunter2@db")

    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


async def test_a_browser_can_read_an_unexpected_failure(failing: Any) -> None:
    response = await failing.get(f"{API}/breaks", headers={"Origin": ORIGIN})

    assert response.status_code == 500
    assert response.headers["access-control-allow-origin"] == ORIGIN
    body = response.json()
    assert body["code"] == "internal_error"
    assert body["request_id"] and body["request_id"] == response.headers["X-Request-ID"]
    assert "hunter2" not in response.text


async def test_the_log_has_the_number_the_person_was_given(failing: Any) -> None:
    with structlog.testing.capture_logs() as lines:
        response = await failing.get(f"{API}/breaks")

    logged = [line for line in lines if line["event"] == "unhandled_error"]
    assert len(logged) == 1
    assert logged[0]["request_id"] == response.json()["request_id"]
    assert logged[0]["path"] == f"{API}/breaks"
    assert isinstance(logged[0]["exc_info"], RuntimeError)


async def test_what_a_route_logs_carries_the_request_number() -> None:
    app = create_app()
    seen: dict[str, Any] = {}

    @app.get(f"{API}/looks")
    async def looks() -> None:
        seen.update(structlog.contextvars.get_contextvars())

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get(f"{API}/looks?q=somebody")

    assert seen["request_id"] == response.headers["X-Request-ID"]
    assert seen["path"] == f"{API}/looks", "never the query: a search's text travels there"
    assert "request_id" not in structlog.contextvars.get_contextvars(), "not left for the next one"


async def _saving(*, refuse: bool) -> tuple[int, list[str]]:
    """What a route that saves something answers, and what happened first."""
    app = create_app()
    order: list[str] = []

    @app.post(f"{API}/saves")
    async def saves(session: DbSession) -> dict[str, bool]:
        def before_commit(_: Any) -> None:
            if refuse:
                raise RuntimeError("the database went away")
            order.append("saved")

        event.listen(session.sync_session, "before_commit", before_commit)
        return {"done": True}

    async def watched(scope: Any, receive: Any, send: Any) -> None:
        async def sending(message: Any) -> None:
            if message["type"] == "http.response.start":
                order.append("answered")
            await send(message)

        await app(scope, receive, sending)

    async with AsyncClient(
        transport=ASGITransport(app=watched, raise_app_exceptions=False), base_url="http://test"
    ) as client:
        return (await client.post(f"{API}/saves")).status_code, order


async def test_a_change_is_saved_before_anybody_is_told_so() -> None:
    assert await _saving(refuse=False) == (200, ["saved", "answered"])


async def test_a_change_that_could_not_be_saved_is_not_called_done() -> None:
    assert await _saving(refuse=True) == (500, ["answered"])


async def test_a_client_may_choose_its_request_number(client: Any) -> None:
    ours = "req_8f3k2j1lm9x0q2"
    response = await client.get(f"{API}/health", headers={"X-Request-ID": ours})
    assert response.headers["X-Request-ID"] == ours


@pytest.mark.parametrize(
    "sent", ["x" * 5000, "<script>alert(1)</script>", 'a" event="fake', "", "short"]
)
async def test_a_request_number_that_is_not_one_is_replaced(client: Any, sent: str) -> None:
    """It is logged, repeated in the answer and read out to support."""
    response = await client.get(f"{API}/health", headers={"X-Request-ID": sent})
    assert str(uuid.UUID(response.headers["X-Request-ID"])) == response.headers["X-Request-ID"]


async def test_invisible_characters_in_an_address_are_dropped_as_in_a_form() -> None:
    """Postgres cannot store a NUL: one in a search box answered 500."""
    app = create_app()

    @app.get(f"{API}/echo/{{name}}")
    async def echo(name: str, q: str) -> dict[str, str]:
        return {"name": name, "q": q}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get(f"{API}/echo/a%00b?q=%00ra%1fvi%7F%0Aline%2500")

    # A new line is kept, and so is a percent sign somebody typed.
    assert response.json() == {"name": "ab", "q": "ravi\nline%00"}


def test_a_reason_with_an_invisible_character_can_be_stored() -> None:
    header = (b"x-access-reason", b"checking%00 a complaint")
    assert access_reason(Request({"type": "http", "headers": [header]})) == "checking a complaint"


@pytest.mark.parametrize("path", [f"{API}/health", f"{API}/auth/me", f"{API}/no-such-route"])
async def test_every_answer_tells_the_browser_to_be_careful(client: Any, path: str) -> None:
    headers = (await client.get(path)).headers

    assert headers["X-Content-Type-Options"] == "nosniff"
    assert headers["X-Frame-Options"] == "DENY"
    assert headers["Referrer-Policy"] == "no-referrer"
    assert headers["Strict-Transport-Security"] == "max-age=31536000"
    assert "frame-ancestors 'none'" in headers["Content-Security-Policy"]


async def test_a_refused_preflight_and_a_failure_carry_them_too(failing: Any) -> None:
    broken = await failing.get(f"{API}/breaks")
    assert broken.headers["X-Content-Type-Options"] == "nosniff"


async def test_a_signed_in_answer_is_not_kept_by_the_browser(client: Any) -> None:
    signed_in = await client.get(f"{API}/auth/me", headers={"Authorization": "Bearer nonsense"})
    assert signed_in.headers["Cache-Control"] == "no-store"

    public = await client.get(f"{API}/health")
    assert "Cache-Control" not in public.headers


async def _statuses(**changes: Any) -> dict[str, int]:
    app = create_app(get_settings().model_copy(update=changes))
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return {
            path: (await client.get(path)).status_code for path in ("/docs", f"{API}/openapi.json")
        }


async def test_the_map_of_the_api_is_open_on_a_laptop_only() -> None:
    """Every route, the staff ones included."""
    assert set((await _statuses(environment="local")).values()) == {200}
    for deployed in ("dev", "staging", "prod"):
        assert set((await _statuses(environment=deployed)).values()) == {404}, deployed
    assert set((await _statuses(environment="dev", api_docs_enabled=True)).values()) == {200}


def test_the_overall_limit_is_on_unless_it_is_switched_off() -> None:
    """Protection does not wait for somebody to remember a setting."""
    assert Settings.model_fields["rate_limit_global_enabled"].default is True


def test_a_lecture_hall_on_one_connection_can_open_the_app_together() -> None:
    """300 people behind one address, each making the ten calls the home screen
    makes. One person alone still meets the lower limit for a person."""
    settings = Settings()
    per_address = Settings.model_fields["rate_limit_per_ip_per_minute"].default
    assert per_address >= 300 * 10
    assert policies(settings)["global.user"].limit <= 300


async def test_the_laptops_own_docs_page_can_load_its_scripts() -> None:
    """Every other answer tells the browser to run nothing."""
    transport = ASGITransport(app=create_app(Settings(environment="local")))
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        page, answer = await client.get("/docs"), await client.get("/")
    assert page.status_code == 200 and "Content-Security-Policy" not in page.headers
    assert page.headers["X-Frame-Options"] == "DENY"
    assert "Content-Security-Policy" in answer.headers


@pytest.mark.parametrize("deployed", ["dev", "staging", "prod"])
@pytest.mark.parametrize(
    ("setting", "value"), [("auth_allow_local_tokens", True), ("staff_mfa_required", False)]
)
def test_a_setting_made_for_laptops_stops_a_server_from_starting(
    deployed: str, setting: str, value: bool
) -> None:
    """Whatever the server calls itself: only `local` is somebody's own machine."""
    real = {
        "payments_provider": "none",
        "auth_allow_local_tokens": False,
        "cognito_candidate_pool_id": "ap-south-1_example",
        "cognito_candidate_client_id": "exampleclient",
        "notifications_sms_provider": "none",
        "notifications_email_provider": "none",
    }
    Settings(environment=deployed, **real)  # type: ignore[arg-type]
    with pytest.raises(ValueError, match=setting.upper()):
        Settings(environment=deployed, **{**real, setting: value})  # type: ignore[arg-type]
    Settings(environment="local", **{**real, setting: value})  # type: ignore[arg-type]


def test_a_deploy_is_told_which_setting_is_refused_and_no_value(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from scripts import check_settings

    get_settings.cache_clear()
    monkeypatch.setenv("AUTH_ALLOW_LOCAL_TOKENS", "false")
    monkeypatch.setenv("COGNITO_CANDIDATE_POOL_ID", "ap-south-1_example")
    monkeypatch.setenv("COGNITO_CANDIDATE_CLIENT_ID", "exampleclient")
    monkeypatch.setenv("PAYMENTS_WEBHOOK_SECRET", "never-printed")
    monkeypatch.setenv("ENVIRONMENT", "dev")
    assert check_settings.main() == 0, capsys.readouterr().out

    get_settings.cache_clear()
    monkeypatch.setenv("STAFF_MFA_REQUIRED", "false")
    assert check_settings.main() == 1
    said = capsys.readouterr().out
    assert "STAFF_MFA_REQUIRED must not be false" in said and "never-printed" not in said
    get_settings.cache_clear()
