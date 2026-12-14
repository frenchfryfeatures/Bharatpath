"""support module. Conversations between a candidate and BharatPath support.

The candidate's routes are mounted here, at `/candidate/support`. Staff answer
from the admin console (`/admin/support/...`), whose router calls this
module's service under the `support.view` and `support.reply` permissions.
"""

from __future__ import annotations

from fastapi import APIRouter

name = "support"
prefix = "/candidate/support"


def get_router() -> APIRouter | None:
    """Return this module's router."""
    from . import router as _router

    return getattr(_router, "router", None)
