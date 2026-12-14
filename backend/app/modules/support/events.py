"""support - domain events. See `domain.USER_MESSAGE_EVENT` and
`domain.STAFF_REPLY_EVENT`; payloads carry ids only, never the words."""

from __future__ import annotations

from app.modules.support.domain import STAFF_REPLY_EVENT, USER_MESSAGE_EVENT

__all__ = ["STAFF_REPLY_EVENT", "USER_MESSAGE_EVENT"]
