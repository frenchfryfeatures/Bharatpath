"""Official recruitment websites listed in the Government Jobs Bulletin."""

from fastapi import APIRouter

name = "government_jobs"
prefix = "/public/government-job-sources"


def get_router() -> APIRouter:
    from .router import public_router

    return public_router


def get_extra_routers() -> tuple[tuple[str, APIRouter], ...]:
    from .router import admin_router

    return (("/admin/government-job-sources", admin_router),)
