"""Support tickets: the pure rules (2026-11-27)."""

from __future__ import annotations

import pytest

from app.core.staff_permissions import roles_granting
from app.modules.support.domain import (
    CANDIDATE_VISIBLE_EVENTS,
    EVENT_KINDS,
    SUPPORT_PERMISSION,
    parse_ticket_reference,
    ticket_reference,
)
from app.modules.support.schemas import SupportHistoryItem


def test_a_ticket_reference_reads_out_and_parses_back() -> None:
    assert ticket_reference(42) == "BP-000042"
    assert parse_ticket_reference(ticket_reference(42)) == 42


@pytest.mark.parametrize(
    ("text", "expected"),
    [("BP-000042", 42), ("bp42", 42), ("#42", 42), (" 42 ", 42), ("BP 7", 7)],
)
def test_ticket_numbers_are_found_however_they_are_typed(text: str, expected: int) -> None:
    assert parse_ticket_reference(text) == expected


@pytest.mark.parametrize("text", ["ravi", "BP-", "42a", "", "٤٢", "1" * 13])
def test_anything_else_is_not_a_ticket_number(text: str) -> None:
    assert parse_ticket_reference(text) is None


def test_a_ticket_is_assigned_only_to_someone_who_can_answer_it() -> None:
    assert roles_granting(SUPPORT_PERMISSION) == {
        "SUPER_ADMIN",
        "OPERATIONS_ADMIN",
        "SUPPORT_AGENT",
    }


def test_the_candidate_never_sees_triage_or_internal_notes() -> None:
    """Priority, assignment and notes are staff's working state; a NOTE is
    words about the person never written to them."""
    assert {"CREATED", "CLOSED", "REOPENED"} == CANDIDATE_VISIBLE_EVENTS
    assert set(CANDIDATE_VISIBLE_EVENTS) <= set(EVENT_KINDS)
    shown = SupportHistoryItem.model_fields["kind"].annotation
    assert set(shown.__args__) == CANDIDATE_VISIBLE_EVENTS  # type: ignore[union-attr]
    assert set(SupportHistoryItem.model_fields) == {"kind", "by", "at"}
