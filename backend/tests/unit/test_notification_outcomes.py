"""Contract checks for localized notifications and the SES boundary."""

from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from pydantic import ValidationError

from app.core.i18n import LOCALE_CODES, load_bundle
from app.modules.notifications import copy, providers
from app.settings import Settings


@pytest.mark.parametrize("locale", sorted(LOCALE_CODES))
def test_notification_copy_never_silently_falls_back(locale):
    english = load_bundle("en")
    local = load_bundle(locale)
    for key, value in english.items():
        if key.startswith(("notice.", "in_app.", "email.", "push.")):
            assert local[key].strip()
            if locale != "en":
                assert local[key] != value, key
    for index, expected in enumerate(copy.TIPS):
        title, body, dest = copy.marketing(locale, index, False)
        assert title and body and dest == expected
    assert copy.marketing(locale, 0, True)[2] == "JOB"
    for event in (
        "INTERVIEW_ALARM",
        "EMPLOYER_MESSAGE",
        "SUPPORT_REPLIED",
        "ASSESSMENT_INVITATION",
        "PROFILE_INCOMPLETE",
        "DAILY_REMINDER",
        "INTERVIEW_FEEDBACK_READY",
        "HIRE_PROPOSED",
    ):
        title, body = copy.phone(event, locale)
        assert title and body and "{" not in body and "http" not in body


@pytest.mark.parametrize("config", ["", "bp-mail"])
async def test_configuration_set_only_on_configured_mail(monkeypatch, config):
    import boto3

    client = Mock()
    client.send_email.return_value = {"MessageId": "ses-test-id"}
    monkeypatch.setattr(boto3, "client", lambda *a, **kw: client)
    monkeypatch.setattr(
        providers,
        "get_settings",
        lambda: SimpleNamespace(notifications_ses_configuration_set=config),
    )
    sender = providers.SesEmailProvider(
        from_address="test@example.test", region="ap-south-1", endpoint_url=None
    )
    assert await sender.send(to="one@example.test", subject="संदेश", body="नमस्ते") == "ses-test-id"
    args = client.send_email.call_args.kwargs
    assert args.get("ConfigurationSetName") == (config or None)
    assert args["Destination"] == {"ToAddresses": ["one@example.test"]}
    assert args["Content"]["Simple"]["Subject"]["Charset"] == "UTF-8"


def test_partial_feedback_config_fails_closed():
    with pytest.raises(ValidationError, match="SES feedback requires"):
        Settings(notifications_feedback_topic_arn="only-a-topic")
