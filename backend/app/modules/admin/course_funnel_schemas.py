"""admin - who looked at a course and who bought it (2026-12-22). Contacts are
masked for every role, as on the learners list."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from app.core.schemas import ApiSchema
from app.modules.admin.analytics_schemas import Window

FunnelStage = Literal["VIEWED", "CHECKOUT_STARTED", "CHECKOUT_ABANDONED"]

NOTE = (
    "Each number counts the people who reached that step in these dates. They are not "
    "the same people followed from one step to the next."
)


class CourseFunnel(ApiSchema):
    code: str
    window: Window
    viewed: int
    checkout_started: int
    #: Of those: the payment failed or was left, and they have not bought since.
    checkout_abandoned: int
    bought: int
    note: str = NOTE


class CourseFunnelPerson(ApiSchema):
    user_id: uuid.UUID
    full_name: str | None
    email_masked: str | None
    phone_masked: str | None
    #: When they reached this step: first opened it, or last tried to pay.
    at: datetime
    #: They own the course today, whenever they bought it.
    bought: bool
    #: The latest reminder about this course. Null when there has been none.
    last_nudge_at: datetime | None


class CourseFunnelPeoplePage(ApiSchema):
    items: list[CourseFunnelPerson]
    next_cursor: str | None
