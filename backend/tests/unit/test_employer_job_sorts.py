"""The employer job list's `sort` is a `Literal` in the router and a table of
keys in the repository; a name in one and not the other is either a documented
sort that answers 422 or one served and not documented."""

from __future__ import annotations

import typing

from app.modules.jobs import repository
from app.modules.jobs.schemas import EmployerJobSort


def test_the_router_offers_exactly_the_sorts_the_repository_has() -> None:
    assert set(typing.get_args(EmployerJobSort)) == set(repository.EMPLOYER_JOB_SORTS)


def test_every_sort_ends_in_the_id_so_a_page_boundary_cannot_fall_between_equals() -> None:
    for field in repository.EMPLOYER_JOB_SORTS.values():
        assert field.keys[-1].sql == "jobs.id"
