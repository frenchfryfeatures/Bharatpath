"""Public listings imported from approved company career boards."""

from fastapi import APIRouter

name = "external_jobs"
prefix = "/public/external-jobs"


def get_router() -> APIRouter:
    from .router import public_router

    return public_router


def get_extra_routers() -> tuple[tuple[str, APIRouter], ...]:
    from .router import admin_router, candidate_router

    return (("/admin/external-jobs", admin_router), ("/candidate/job-feed", candidate_router))
