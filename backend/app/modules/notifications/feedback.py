"""SES event publishing via a private SNS subscription and SQS queue.

Only the message ID and keyed address digest are used for matching. Never log
the body, addresses, message headers, diagnostics, or receipt handles.
"""

import asyncio
import hashlib
import hmac
import json
from collections import Counter
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session_factory
from app.core.logging import get_logger
from app.settings import get_settings

logger = get_logger(__name__)
RANK = {None: 0, "DELIVERY": 1, "UNDETERMINED": 2, "TRANSIENT": 3, "PERMANENT": 4, "COMPLAINT": 5}


def address_key(address: str) -> str | None:
    secret = get_settings().notifications_feedback_secret
    if not secret:
        return None
    return hmac.new(
        secret.get_secret_value().encode(), address.strip().casefold().encode(), hashlib.sha256
    ).hexdigest()


async def blocked(session: AsyncSession, key: str | None) -> bool:
    if not key:
        return False
    return bool(
        await session.scalar(
            text("""
        SELECT EXISTS(SELECT 1 FROM notifications WHERE email_key=:key
        AND email_feedback IN ('PERMANENT','COMPLAINT'))
    """),
            {"key": key},
        )
    )


def parse(body: str) -> tuple[str, str, str]:
    settings = get_settings()
    envelope = json.loads(body)
    if (
        envelope["Type"] != "Notification"
        or not settings.notifications_feedback_topic_arn
        or envelope["TopicArn"] != settings.notifications_feedback_topic_arn
    ):
        raise ValueError("unexpected source")
    event = json.loads(envelope["Message"])
    mail = event["mail"]
    if mail["tags"]["ses:configuration-set"] != [settings.notifications_ses_configuration_set]:
        raise ValueError("unexpected configuration")
    kind = event["eventType"]
    if kind == "Bounce":
        detail = event["bounce"]
        status = detail["bounceType"].upper()
        if status not in ("TRANSIENT", "PERMANENT", "UNDETERMINED"):
            raise ValueError("unknown bounce")
        recipients = [r["emailAddress"] for r in detail["bouncedRecipients"]]
    elif kind == "Complaint":
        if event["complaint"].get("complaintFeedbackType") == "not-spam":
            raise ValueError("manual review required")
        status = "COMPLAINT"
        recipients = [r["emailAddress"] for r in event["complaint"]["complainedRecipients"]]
    elif kind == "Delivery":
        status = "DELIVERY"
        recipients = event["delivery"]["recipients"]
    else:
        raise ValueError("unknown event")
    # The notification adapter issues one SES call per address.
    if len(recipients) != 1 or mail["destination"] != recipients or not mail["messageId"]:
        raise ValueError("ambiguous recipient")
    key = address_key(recipients[0])
    if not key:
        raise ValueError("matching key unavailable")
    return mail["messageId"], key, status


async def apply_feedback(session: AsyncSession, body: str) -> str:
    ref, key, status = parse(body)
    row = (
        await session.execute(
            text("""
        SELECT id, email_feedback,template_code FROM notifications WHERE provider='ses'
        AND channel='EMAIL' AND state='SENT' AND provider_ref=:ref AND email_key=:key
        FOR UPDATE
    """),
            {"ref": ref, "key": key},
        )
    ).one_or_none()
    if not row:
        # May be racing the send transaction. Allow SQS redelivery.
        raise ValueError("unknown send")
    if RANK.get(row.email_feedback, 0) >= RANK[status]:
        return "duplicate"
    await session.execute(
        text("""
        UPDATE notifications SET email_feedback=:status,feedback_at=now() WHERE id=:id
    """),
        {"status": status, "id": row.id},
    )
    if row.template_code == "EMAIL_MANDATE_PRE_DEBIT" and status != "DELIVERY":
        logger.warning("pre_debit_email_feedback", notification_id=str(row.id), outcome=status)
    return status


async def drain(client: Any, queue: str) -> dict[str, int]:
    counts: Counter[str] = Counter()
    for _ in range(10):
        batch = await asyncio.to_thread(
            client.receive_message, QueueUrl=queue, MaxNumberOfMessages=10, WaitTimeSeconds=1
        )
        if not batch.get("Messages"):
            break
        for msg in batch["Messages"]:
            try:
                async with get_session_factory()() as session, session.begin():
                    status = await apply_feedback(session, msg["Body"])
                await asyncio.to_thread(
                    client.delete_message, QueueUrl=queue, ReceiptHandle=msg["ReceiptHandle"]
                )
                counts[status] += 1
            except Exception as exc:
                # A failed or untrusted event is left for retry and the dead letter queue.
                logger.warning("email_feedback_retry", error_type=type(exc).__name__)
                counts["retry"] += 1
    return dict(counts)


async def poll() -> dict[str, int]:
    settings = get_settings()
    if not settings.notifications_feedback_queue_url:
        return {}
    import boto3

    client = boto3.client(
        "sqs", region_name=settings.aws_region, endpoint_url=settings.aws_endpoint_url
    )
    return await drain(client, settings.notifications_feedback_queue_url)
