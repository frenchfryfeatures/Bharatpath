"""Every whole number a caller can put in a URL has a ceiling.

Without one, a number past what Postgres can hold reaches the query and comes
back as a 500: our fault, in the logs, for a request that was simply wrong.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from app.main import app

#: What a Postgres `bigint` holds.
BIGINT_MAX = 2**63 - 1


def _whole_numbers() -> Iterator[tuple[str, dict[str, Any]]]:
    for path, operations in app.openapi()["paths"].items():
        for method, operation in operations.items():
            for parameter in operation.get("parameters", []):
                schema = parameter["schema"]
                for option in schema.get("anyOf", [schema]):
                    if option.get("type") == "integer":
                        yield f"{method.upper()} {path} ?{parameter['name']}", option


def test_every_whole_number_in_a_url_has_a_ceiling_the_database_can_hold() -> None:
    found = dict(_whole_numbers())
    assert len(found) > 40, "the schema was not read"

    unbounded = [
        where
        for where, option in found.items()
        if option.get("maximum", option.get("exclusiveMaximum", BIGINT_MAX + 1)) > BIGINT_MAX
    ]

    assert unbounded == []
