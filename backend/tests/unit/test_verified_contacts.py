"""An address opens an account only once its owner has proved it is theirs.

First sign-in links a waiting invitation by email (or a college's roster entry
by phone), so a contact Cognito has not confirmed must count as no contact.
"""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from app.core.auth.cognito import CognitoIdentityProvider
from app.core.auth.tokens import InvalidTokenError, ProviderProfile, VerifiedToken
from app.core.errors import AppError
from app.settings import Settings

TOKEN = VerifiedToken(subject="sub-1", pool="BUSINESS")


def _provider(answer: httpx.Response | Exception) -> CognitoIdentityProvider:
    settings = Settings(
        environment="local",
        auth_allow_local_tokens=False,
        cognito_business_pool_id="ap-south-1_test",
        cognito_business_client_id="client",
    )
    provider = CognitoIdentityProvider(settings)

    def _reply(request: httpx.Request) -> httpx.Response:
        assert json.loads(request.content) == {"AccessToken": "raw"}
        if isinstance(answer, Exception):
            raise answer
        return answer

    provider._http = httpx.AsyncClient(transport=httpx.MockTransport(_reply))
    return provider


def _user(**attributes: str) -> httpx.Response:
    listed = [{"Name": name, "Value": value} for name, value in attributes.items()]
    return httpx.Response(200, json={"Username": "u", "UserAttributes": listed})


async def _profile(answer: httpx.Response | Exception) -> ProviderProfile:
    return await _provider(answer).fetch_profile("raw", TOKEN)


async def test_a_confirmed_address_is_used() -> None:
    profile = await _profile(_user(email="asha@example.test", email_verified="true"))
    assert (profile.email, profile.phone) == ("asha@example.test", None)


@pytest.mark.parametrize("flag", ["false", "", None])
async def test_an_unconfirmed_address_opens_no_account(flag: str | None) -> None:
    attributes = {"email": "asha@example.test"} | ({} if flag is None else {"email_verified": flag})
    with pytest.raises(AppError) as refused:
        await _profile(_user(**attributes))
    assert (refused.value.status_code, refused.value.code) == (403, "account_email_unverified")


async def test_an_unconfirmed_phone_is_left_out() -> None:
    """A college finds its invited students by phone too."""
    profile = await _profile(
        _user(
            email="asha@example.test",
            email_verified="true",
            phone_number="+919800000000",
            phone_number_verified="false",
        )
    )
    assert (profile.email, profile.phone) == ("asha@example.test", None)


async def test_a_confirmed_phone_is_used() -> None:
    profile = await _profile(_user(phone_number="+919800000000", phone_number_verified="true"))
    assert (profile.email, profile.phone) == (None, "+919800000000")


@pytest.mark.parametrize(
    "answer",
    [
        httpx.ConnectTimeout("slow"),
        httpx.Response(500, json={}),
        httpx.Response(400, json={"__type": "TooManyRequestsException"}),
        httpx.Response(200, text="not json"),
    ],
    ids=["no answer", "their failure", "throttled", "unreadable"],
)
async def test_when_the_profile_cannot_be_read_the_person_is_asked_to_try_again(
    answer: httpx.Response | Exception,
) -> None:
    """An account made without its address could never be matched to an invitation."""
    with pytest.raises(AppError) as refused:
        await _profile(answer)
    assert (refused.value.status_code, refused.value.code) == (503, "sign_in_unavailable")


async def test_a_token_the_sign_in_service_has_cancelled_is_not_signed_in() -> None:
    with pytest.raises(InvalidTokenError):
        await _profile(httpx.Response(400, json={"__type": "NotAuthorizedException"}))


async def test_an_id_token_is_held_to_the_same_rule(monkeypatch: pytest.MonkeyPatch) -> None:
    provider = _provider(_user())
    claims: dict[str, Any] = {
        "sub": "sub-1",
        "token_use": provider._settings.cognito_token_use,
        "client_id": "client",
        "email": "asha@example.test",
        "email_verified": False,
        "phone_number": "+919800000000",
        "phone_number_verified": True,
    }
    monkeypatch.setattr(provider, "_pool_from_issuer", lambda raw: "BUSINESS")
    monkeypatch.setattr(provider, "_decode", lambda raw, pool: claims)

    token = await provider.verify("raw")

    assert (token.email, token.phone) == (None, "+919800000000")
