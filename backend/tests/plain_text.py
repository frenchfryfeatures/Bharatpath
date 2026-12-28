"""Looking for a private value in a page or a log entry."""

from __future__ import annotations

import re

_RANDOM = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
    r"|\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?",
    re.IGNORECASE,
)


def without_ids_and_times(text: str) -> str:
    """The text less every whole UUID and timestamp in it. Search this for a
    short number: by chance either of them can hold its digits."""
    return _RANDOM.sub("", text)
