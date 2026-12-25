"""structlog configuration with a PII redaction filter.

Two things must never appear in a log line, and both are enforced here rather
than by remembering:

  * **OTP values.** Twilio Verify generates and checks the code, so no OTP
    should ever reach our process at all - this filter is the second line.
  * **Candidate PII.** Phone, email, name, and raw resume text. Under the DPDP
    Act a log aggregator full of resumes is a data store nobody is treating
    like one.
"""

from __future__ import annotations

import logging
import re
import sys
from typing import Any

import structlog
from structlog.typing import EventDict, WrappedLogger

# Keys whose values are replaced wholesale, at any depth.
REDACTED_KEYS = frozenset(
    {
        "phone",
        "phone_number",
        "mobile",
        "email",
        "email_address",
        "name",
        "full_name",
        "first_name",
        "last_name",
        "otp",
        "otp_code",
        "code",
        "password",
        "token",
        "access_token",
        "id_token",
        "refresh_token",
        "authorization",
        "auth_token",
        "secret",
        "api_key",
        "resume_text",
        "parsed",
        "raw_model_response",
        "cognito_sub",
    }
)

REDACTION = "[redacted]"

# Belt and braces: catch a phone number or email that arrives inside a string
# rather than under one of the keys above.
#
# Our own ids and dates are matched first and put back: one id in six holds ten
# digits in a row, and a log without its dates and reference numbers cannot
# answer the question it was kept for.
_ID_OR_DATE = (
    r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b"
    r"|\b[0-9a-f]{32}\b"
    r"|\b20\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?![\d-])"
)
_PHONE_RE = re.compile(rf"({_ID_OR_DATE})|\+?\d[\d\s\-]{{8,14}}\d")
# Bounded, so a long text without an address costs no more than reading it.
_EMAIL_RE = re.compile(r"[\w.+-]{1,64}@[\w-]{1,63}\.[\w.]{1,190}")


def _scrub(value: Any, depth: int = 0) -> Any:
    if depth > 6:
        return value
    if isinstance(value, dict):
        return {
            k: (REDACTION if k.lower() in REDACTED_KEYS else _scrub(v, depth + 1))
            for k, v in value.items()
        }
    if isinstance(value, (list, tuple)):
        return type(value)(_scrub(v, depth + 1) for v in value)
    if isinstance(value, str):
        value = _EMAIL_RE.sub(REDACTION, value)
        return _PHONE_RE.sub(lambda found: found.group(1) or REDACTION, value)
    return value


def redact_pii(_logger: WrappedLogger, _method: str, event_dict: EventDict) -> EventDict:
    """structlog processor. Runs on every event, in every environment."""
    return {
        k: (REDACTION if k.lower() in REDACTED_KEYS else _scrub(v)) for k, v in event_dict.items()
    }


class _PathOnly(logging.Filter):
    """The web server's own access line, without the query: a staff search
    carries the name, email or phone that was looked for."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) == 5:
            record.args = (*args[:2], str(args[2]).partition("?")[0], *args[3:])
        return True


def configure_logging(*, debug: bool = False) -> None:
    logging.basicConfig(
        format="%(message)s", stream=sys.stdout, level=logging.DEBUG if debug else logging.INFO
    )
    # DEBUG=true should mean *our* debug output, not every HTTP hop boto3 makes
    # to S3/SQS. Without this, one resume preview prints dozens of botocore lines.
    for noisy in (
        "botocore",
        "boto3",
        "s3transfer",
        "urllib3",
        "aiobotocore",
        "kombu",
        "asyncio",
        "httpcore",
        "httpx",
        "openai",
        "multipart",
        "watchfiles",
    ):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    access = logging.getLogger("uvicorn.access")
    if not any(isinstance(known, _PathOnly) for known in access.filters):
        access.addFilter(_PathOnly())
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            # Before the filter, so a failure's own words pass through it too:
            # a database error quotes the value it refused.
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            redact_pii,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            (structlog.dev.ConsoleRenderer() if debug else structlog.processors.JSONRenderer()),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(
            logging.DEBUG if debug else logging.INFO
        ),
        cache_logger_on_first_use=True,
    )


def get_logger(name: str | None = None) -> Any:
    return structlog.get_logger(name)
