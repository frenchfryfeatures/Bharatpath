"""ai_interviews module. An employer's paid interviews: packages, seats, invitations, recordings."""

from __future__ import annotations

from fastapi import APIRouter

name = "ai_interviews"
prefix = "/employer/ai-interviews"


def get_router() -> APIRouter | None:
    """Return this module's router."""
    from . import router as _router

    return getattr(_router, "router", None)


def get_extra_routers() -> tuple[tuple[str, APIRouter], ...]:
    """The student's side: their invitations, and the interview itself."""
    from . import router as _router

    return (("/candidate/ai-interviews", _router.candidate_router),)
