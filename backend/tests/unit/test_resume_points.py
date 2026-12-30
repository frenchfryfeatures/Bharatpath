"""The three points: advice about writing, and nothing else."""

from typing import Any

import pytest

from app.modules.resume.points import MAX_POINTS, safe_points

DOCUMENT: dict[str, Any] = {"experience": [{}, {}], "projects": [], "skills": ["SQL"]}


def _point(advice: str, section: str = "experience", entry: int | None = 0) -> dict[str, Any]:
    return {"section": section, "entry": entry, "advice": advice}


def test_good_advice_is_kept_in_order_and_stops_at_three() -> None:
    advice = [
        "Say what changed after you rebuilt the billing page at Infosys.",
        "Name the tools you used in your second job.",
        "Add your CGPA or percentage beside your degree.",
        "Group your skills by kind.",
    ]
    kept = safe_points([_point(a) for a in advice], DOCUMENT)
    assert [p["advice"] for p in kept] == advice[:MAX_POINTS]


@pytest.mark.parametrize(
    "advice",
    [
        "This will raise your score.",
        "Your BharatPath rating depends on this.",
        "This improves your chances with employers.",
        "Add your age.",
        "Put your D.O.B. at the top.",
        "Mention that you are 24 years old.",
        "Say whether you are married.",
        "Add your father's name.",
        "Add a photo.",
        "Move priya@example.com to the top.",
        "Call out +91 98765 43210 in the header.",
        "Link to github.com/priya here.",
        "Call out (987) 654-3210 near the top.",
        "Say you are a 24-year-old graduate.",
        "Explain your maternity leave.",
        "Mention your son and daughter.",
        "This will raise your ratings.",
        "A clearer summary helps you score higher.",
        "You are more likely to be hired with this.",
        "This helps you get the job.",
        "",
        "   ",
        "a" * 201,
    ],
)
def test_advice_we_never_give_is_dropped_and_the_rest_stays(advice: str) -> None:
    good = "Name the tools you used in this project."
    assert [p["advice"] for p in safe_points([_point(advice), _point(good)], DOCUMENT)] == [good]


@pytest.mark.parametrize(
    "advice",
    [
        "Say how you managed the 2024 campaign.",
        "Mention what your team built with Node.js.",
        "Say why you moved the site to ASP.NET and Socket.io.",
        "Add the languages you used, such as Java 17.",
        "Explain how you cut page load time.",
        "Add your main subjects beside your B.Com degree.",
        "Say what you specialised in during M.Com.",
        "Add what you did during your 2019-2024 degree.",
        "Name the Photoshop tools you used for the posters.",
        "Say what kind of photography you did for the magazine.",
        "Explain what your search ranking project changed.",
        "Add the rank you reached in the coding contest.",
        "Say how the app's rating changed after your release.",
        "Name the data you used for the fraud scoring model.",
        "Say how many children you taught in each class.",
        "Say what you handled in the family business.",
        "Say how many patients you looked after on the maternity ward.",
    ],
)
def test_ordinary_words_are_not_mistaken_for_private_ones(advice: str) -> None:
    assert safe_points([_point(advice)], DOCUMENT)


def test_a_point_about_an_entry_that_is_not_there_is_about_the_section() -> None:
    kept = safe_points(
        [_point("Say what you built.", entry=5), _point("Add a project.", "projects", 0)], DOCUMENT
    )
    assert [p["entry"] for p in kept] == [None, None]


@pytest.mark.parametrize("raw", [None, "text", {}, [None, 3, "x", {"advice": "No section"}]])
def test_an_answer_of_the_wrong_shape_is_no_points(raw: object) -> None:
    assert safe_points(raw, DOCUMENT) == []


def test_the_same_advice_twice_is_shown_once() -> None:
    assert len(safe_points([_point("Name the tools."), _point("name the  tools.")], DOCUMENT)) == 1
