"""One completion rule, one percentage (2026-12-21).

A course is complete when every published lesson is watched **and** every
required, published assessment is passed. The percentage every screen shows is
one function, and 100 means complete and nothing else.
"""

from __future__ import annotations

from itertools import product

import pytest

from app.modules.courses.domain import (
    COMPLETION_RULE_VERSION,
    CourseProgress,
    ProgressItem,
    displayed_percent,
    evaluate_completion,
    percent_complete,
    progress_percent,
    resolve_weights,
)


def _lessons_only_rule(total: int, done: int) -> tuple[bool, str]:
    """The rule as it stood until 2026-12-21, kept here as the reference."""
    if total <= 0:
        return False, "course_has_no_lessons"
    if done < total:
        return False, "lessons_incomplete"
    return True, "complete"


@pytest.mark.parametrize("total", range(5))
@pytest.mark.parametrize("done", range(5))
def test_a_course_without_assessments_judges_exactly_as_before(total: int, done: int) -> None:
    decision = evaluate_completion(CourseProgress(total, done))
    assert (decision.complete, decision.reason) == _lessons_only_rule(total, done)
    assert decision.rule_version == COMPLETION_RULE_VERSION


def test_an_unpassed_required_assessment_blocks_completion() -> None:
    decision = evaluate_completion(CourseProgress(3, 3, assessments_total=2, assessments_passed=1))
    assert not decision.complete
    assert decision.reason == "assessments_incomplete"


def test_lessons_still_come_first_in_the_reason() -> None:
    decision = evaluate_completion(CourseProgress(3, 2, assessments_total=1, assessments_passed=0))
    assert decision.reason == "lessons_incomplete"


def test_all_lessons_and_all_assessments_complete() -> None:
    decision = evaluate_completion(CourseProgress(3, 3, assessments_total=2, assessments_passed=2))
    assert decision.complete
    assert decision.reason == "complete"


def test_no_lessons_never_completes_even_with_assessments_passed() -> None:
    decision = evaluate_completion(CourseProgress(0, 0, assessments_total=2, assessments_passed=2))
    assert not decision.complete
    assert decision.reason == "course_has_no_lessons"


def test_the_rule_version_names_lessons_and_assessments() -> None:
    assert COMPLETION_RULE_VERSION == "lessons-and-assessments-1-2026-12-21"


def test_percent_is_100_only_when_every_item_is_done() -> None:
    for done_flags in product((False, True), repeat=4):
        for weights in product((1, 2, 3), repeat=4):
            items = [ProgressItem(w, d) for w, d in zip(weights, done_flags, strict=True)]
            assert (progress_percent(items) == 100) == all(done_flags)


def test_weights_are_relative_and_the_percent_rounds_down() -> None:
    assert progress_percent([ProgressItem(1, True), ProgressItem(3, False)]) == 25
    assert progress_percent([ProgressItem(1, False), ProgressItem(3, True)]) == 75
    assert (
        progress_percent([ProgressItem(1, True), ProgressItem(1, False), ProgressItem(1, False)])
        == 33
    )


def test_no_items_is_zero_percent() -> None:
    assert progress_percent([]) == 0


def test_a_weight_below_one_is_refused() -> None:
    with pytest.raises(ValueError):
        progress_percent([ProgressItem(0, True)])


def test_percent_complete_counts_required_assessments_with_equal_weight() -> None:
    assert percent_complete(CourseProgress(2, 2, assessments_total=2, assessments_passed=0)) == 50
    assert percent_complete(CourseProgress(2, 2, assessments_total=2, assessments_passed=1)) == 75
    assert percent_complete(CourseProgress(2, 2, assessments_total=2, assessments_passed=2)) == 100


def test_a_course_with_no_lessons_never_displays_100() -> None:
    items = [ProgressItem(1, True)]
    assert displayed_percent(items, CourseProgress(0, 0, 1, 1)) == 99
    # ...and the same items read 100 once the course really is complete.
    assert displayed_percent(items, CourseProgress(1, 1, 1, 1)) == 100


def test_displayed_percent_never_reaches_100_while_something_is_pending() -> None:
    items = [ProgressItem(1, True), ProgressItem(1, True), ProgressItem(1, True)]
    assert displayed_percent(items, CourseProgress(2, 2, 1, 0)) == 99
    assert displayed_percent(items, CourseProgress(2, 2, 1, 1)) == 100


# ---------------------------------------------------------------------------
# A weight nobody set (MANUAL mode)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("typed", "resolved"),
    [
        ([], []),
        ([None, None], [1, 1]),
        ([2, None, 4], [2, 3, 4]),
        ([1, None, 2], [1, 2, 2]),  # the average, 1.5, rounds half up
        ([None, 7], [7, 7]),
        ([5, 5, 5], [5, 5, 5]),
    ],
)
def test_an_item_nobody_weighed_counts_as_the_average_of_the_rest(
    typed: list[int | None], resolved: list[int]
) -> None:
    """A new lesson added to a live course starts at the current average, so it
    neither vanishes from the percentage nor dominates it."""
    assert resolve_weights(typed) == resolved


def test_a_resolved_weight_is_never_below_1() -> None:
    assert all(w >= 1 for w in resolve_weights([1, None, 1, None]))
