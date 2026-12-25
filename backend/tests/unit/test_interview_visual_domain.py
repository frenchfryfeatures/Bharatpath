"""The video interview's pure rules: what the model may answer, and how what
it saw becomes feedback in words."""

from __future__ import annotations

import re
from typing import Any

import pytest

from app.core.storage import UPLOAD_PREFIX
from app.modules.interview import visual_copy as copy
from app.modules.interview.bank import ANSWER_SECONDS, QUESTIONS_PER_SESSION
from app.modules.interview.visual_domain import (
    AREAS,
    LIVE_TIP_CODES,
    MAX_PHOTOS_PER_ANSWER,
    PHOTO_FIELDS,
    PHOTO_INTERVAL_SECONDS,
    AnswerPhotos,
    ObservationsInvalid,
    assemble,
    live_tips,
    parse_observations,
    photo_id,
    photo_key,
    photo_prefix,
    safe_detail,
    valid_photo_sizes,
    video_enabled_from_config,
)

GOOD: dict[str, Any] = {
    "unusable_reason": "none",
    "other_faces": "none",
    "real_people": "one",
    "posture": "upright",
    "facing": "towards_camera",
    "eyes": "towards_screen",
    "framing": "good",
    "camera_height": "eye_level",
    "lighting": "clear",
    "background": "tidy",
    "attire": "ready",
    "distractions": [],
    "detail": None,
    "confidence": "high",
}


def _photos(count: int = 18, **changed: Any) -> list[dict[str, Any]]:
    return [{**GOOD, "photo_id": photo_id(0, n), **changed} for n in range(count)]


def _answer(index: int, *photos: dict[str, Any], camera_off: int = 0) -> AnswerPhotos:
    return AnswerPhotos(question_index=index, observations=photos, camera_off_seconds=camera_off)


def _interview(changes: dict[int, tuple[int, dict[str, Any]]]) -> list[AnswerPhotos]:
    """Six answers of eighteen photos. `changes[answer] = (how many, what)`."""
    answers = []
    for index in range(QUESTIONS_PER_SESSION):
        count, changed = changes.get(index, (0, {}))
        answers.append(_answer(index, *_photos(count, **changed), *_photos(18 - count)))
    return answers


def _area(feedback: Any, code: str) -> Any:
    return next(a for a in feedback.areas if a.code == code)


# --- photos -----------------------------------------------------------------------
def test_a_photo_every_five_seconds_fills_a_whole_answer() -> None:
    assert PHOTO_INTERVAL_SECONDS == 5
    assert MAX_PHOTOS_PER_ANSWER == ANSWER_SECONDS // PHOTO_INTERVAL_SECONDS == 24


def test_photo_sizes_are_bounded() -> None:
    assert valid_photo_sizes([30_000] * 24)
    assert not valid_photo_sizes([])
    assert not valid_photo_sizes([30_000] * 25)
    assert not valid_photo_sizes([30_000, 10])
    assert not valid_photo_sizes([30_000, 5_000_000])


def test_a_photo_key_sits_under_its_answers_prefix() -> None:
    key = photo_key(user_id="u", session_id="s", question_index=2, slot=7)
    assert key == "uploads/interview-photos/u/s/2/7"
    assert key.startswith(UPLOAD_PREFIX), "where the bucket itself deletes within a day"
    assert key.startswith(photo_prefix(user_id="u", session_id="s", question_index=2))


# --- what the model may answer ------------------------------------------------------
def _reply(*photos: dict[str, Any]) -> dict[str, Any]:
    return {"photos": list(photos)}


def test_a_complete_reply_is_read_in_photo_order() -> None:
    first, second = _photos(2)
    parsed = parse_observations(_reply(second, first), photo_ids=("Q1-1", "Q1-2"))
    assert [p["photo_id"] for p in parsed] == ["Q1-1", "Q1-2"]


@pytest.mark.parametrize(
    "broken",
    [
        {},
        [],
        {"photos": []},
        _reply(_photos(1)[0]),
        _reply(*_photos(2), {**GOOD, "photo_id": "Q9-9"}),
        _reply(_photos(1)[0], _photos(1)[0]),
        _reply(_photos(1)[0], {**_photos(2)[1], "posture": "dancing"}),
        _reply(_photos(1)[0], {**_photos(2)[1], "distractions": ["dog"]}),
        _reply(_photos(1)[0], {**_photos(2)[1], "emotion": "nervous"}),
        _reply(_photos(1)[0], {k: v for k, v in _photos(2)[1].items() if k != "lighting"}),
    ],
)
def test_a_reply_outside_the_shape_is_refused_never_repaired(broken: Any) -> None:
    with pytest.raises(ObservationsInvalid):
        parse_observations(broken, photo_ids=("Q1-1", "Q1-2"))


@pytest.mark.parametrize(
    "words",
    ["A young man on a chair", "Dark skin in shadow", "She looks nervous", "Wearing a hijab"],
)
def test_a_detail_about_the_person_is_dropped(words: str) -> None:
    assert safe_detail(words) is None


def test_a_detail_about_the_room_is_kept_and_cut() -> None:
    assert safe_detail(" Bright window behind the chair ") == "Bright window behind the chair"
    assert safe_detail("") is None and safe_detail(None) is None
    assert safe_detail("lamp " * 60) is None


def test_no_field_asks_about_the_person() -> None:
    """OpenAI forbids inferring emotion here, and so do we. Nothing below may
    be added without changing what students agreed to."""
    words = [
        "emotion",
        "mood",
        "confident",
        "nervous",
        "gender",
        "skin",
        "body",
        "attract",
        "religio",
        "caste",
        "disab",
    ]
    said = " ".join([*PHOTO_FIELDS, *(v for values in PHOTO_FIELDS.values() for v in values)])
    assert not [w for w in words if w in said.replace("confidence", "")]


# --- from photos to words -------------------------------------------------------------
def test_a_good_interview_is_five_strengths() -> None:
    feedback = assemble(_interview({}))
    assert feedback.enough
    assert [a.code for a in feedback.areas] == [a.code for a in AREAS]
    assert {a.level for a in feedback.areas} == {"STRONG"}
    assert feedback.noticed == () and feedback.photos_reviewed == 108


def test_a_problem_in_one_answer_is_never_mentioned() -> None:
    feedback = assemble(_interview({2: (18, {"lighting": "bright_behind"})}))
    assert _area(feedback, "SETTING").level == "STRONG"


def test_a_few_stray_photos_are_not_a_pattern() -> None:
    slouch = {"posture": "slouching"}
    feedback = assemble(_interview({0: (3, slouch), 4: (3, slouch)}))
    assert _area(feedback, "POSTURE").level == "STRONG"


def test_a_pattern_in_some_answers_is_developing_and_in_most_a_focus_area() -> None:
    behind = {"lighting": "bright_behind", "detail": "Bright window behind the chair"}
    some = assemble(_interview(dict.fromkeys((0, 2), (18, behind))))
    setting = _area(some, "SETTING")
    assert setting.level == "DEVELOPING"
    [issue] = setting.issues
    assert issue.code == "LIGHT_BEHIND" and issue.question_indexes == (0, 2)
    assert issue.example == "Bright window behind the chair"

    most = assemble(_interview(dict.fromkeys(range(4), (18, behind))))
    assert _area(most, "SETTING").level == "FOCUS_AREA"


def _eye_contact(**changed: Any) -> Any:
    return _area(assemble(_interview(dict.fromkeys(range(6), (12, changed)))), "EYE_CONTACT")


@pytest.mark.parametrize("where", ["to_one_side", "down"])
def test_eyes_off_the_screen_are_told_from_a_turned_head(where: str) -> None:
    area = _eye_contact(eyes=where)
    assert [issue.code for issue in area.issues] == ["EYES_AWAY"]
    assert area.level == "FOCUS_AREA"
    assert "cheating" in copy.ISSUES["EYES_AWAY"].why


def test_a_head_turned_a_little_is_judged_by_its_eyes() -> None:
    assert _eye_contact(facing="partly_away").level == "STRONG", "the eyes are on the lens"
    aside = _eye_contact(facing="partly_away", eyes="to_one_side")
    assert [issue.code for issue in aside.issues] == ["EYES_AWAY"]
    unseen = _eye_contact(facing="partly_away", eyes="not_visible")
    assert [issue.code for issue in unseen.issues] == ["LOOKING_AWAY"]


def test_looking_away_is_said_once() -> None:
    turned = _eye_contact(eyes="to_one_side", facing="away")
    assert [issue.code for issue in turned.issues] == ["LOOKING_AWAY"]
    reading = _eye_contact(eyes="down", distractions=["looking_down_at_notes"])
    assert [issue.code for issue in reading.issues] == ["READING_NOTES"]


def test_eyes_nobody_could_see_are_not_judged() -> None:
    assert _eye_contact(eyes="not_visible").level == "STRONG"


def test_a_hand_over_the_eyes_is_advice_of_its_own() -> None:
    """The client held a hand over their eyes and heard nothing (2026-12-25)."""
    covered: dict[str, Any] = {"eyes": "not_visible", "distractions": ["hand_covering_eyes"]}
    assert [issue.code for issue in _eye_contact(**covered).issues] == ["EYES_HIDDEN"]
    # The model may not say which way a face it cannot see is pointing.
    unseen = _eye_contact(**covered, facing="not_visible")
    assert [issue.code for issue in unseen.issues] == ["EYES_HIDDEN"]
    assert unseen.level == "FOCUS_AREA"


def test_photos_described_before_the_eyes_were_asked_about_still_count() -> None:
    """An interview half done on 2026-12-24 has both kinds."""
    old = [{key: value for key, value in p.items() if key != "eyes"} for p in _photos()]
    answers = [_answer(0, *old), *_interview({})[1:]]
    assert _area(assemble(answers), "EYE_CONTACT").level == "STRONG"


def test_low_confidence_photos_are_not_evidence() -> None:
    unsure = {"posture": "slouching", "confidence": "low"}
    feedback = assemble(_interview(dict.fromkeys(range(6), (10, unsure))))
    assert _area(feedback, "POSTURE").level == "STRONG"


def test_too_little_evidence_says_so() -> None:
    feedback = assemble([_answer(0, *_photos(5)), _answer(1, *_photos(5))])
    assert {a.level for a in feedback.areas} == {None}
    assert not feedback.enough


def test_a_room_too_dark_to_see_is_advice_about_light() -> None:
    dark = {"unusable_reason": "too_dark"}
    feedback = assemble(_interview(dict.fromkeys(range(6), (18, dark))))
    assert _area(feedback, "SETTING").level == "FOCUS_AREA"
    assert [i.code for i in _area(feedback, "SETTING").issues] == ["LIGHT_DIM"]
    assert _area(feedback, "POSTURE").level is None


def test_lying_back_is_advice_and_is_noticed() -> None:
    feedback = assemble(_interview(dict.fromkeys(range(6), (18, {"posture": "reclining"}))))
    assert _area(feedback, "POSTURE").level == "FOCUS_AREA"
    assert [n.code for n in feedback.noticed] == ["RECLINING"]


# --- what was noticed -------------------------------------------------------------------
def _noticed(feedback: Any) -> dict[str, tuple[int, ...]]:
    return {n.code: n.question_indexes for n in feedback.noticed}


def test_a_second_person_needs_two_sure_photos() -> None:
    other = {"real_people": "two_or_more"}
    assert _noticed(assemble(_interview({1: (1, other)}))) == {}
    assert _noticed(assemble(_interview({1: (1, other), 2: (1, other)}))) == {
        "ANOTHER_PERSON": (1, 2)
    }
    maybe = {**other, "confidence": "low"}
    assert _noticed(assemble(_interview({1: (9, maybe)}))) == {}


def test_a_poster_is_never_another_person() -> None:
    poster = {"other_faces": "poster_photo_or_screen"}
    assert _noticed(assemble(_interview(dict.fromkeys(range(6), (18, poster))))) == {}


def test_leaving_the_frame_and_switching_the_camera_off_are_noticed_after_15_seconds() -> None:
    nobody = {"real_people": "none"}
    assert _noticed(assemble(_interview({3: (2, nobody)}))) == {}
    assert _noticed(assemble(_interview({3: (3, nobody)}))) == {"OUT_OF_FRAME": (3,)}

    off = [_answer(0, *_photos(18), camera_off=8), _answer(1, camera_off=7)]
    assert _noticed(assemble(off)) == {"CAMERA_OFF": (0, 1)}
    covered = {"unusable_reason": "blocked"}
    assert _noticed(assemble(_interview({5: (3, covered)}))) == {"CAMERA_OFF": (5,)}


# --- tips while the interview goes on -------------------------------------------------------
def _tips(*answers: tuple[int, dict[str, Any]]) -> list[str]:
    """One entry per reviewed answer of 18: how many photos, and what they showed."""
    return live_tips(
        [
            _answer(index, *_photos(count, **changed), *_photos(18 - count))
            for index, (count, changed) in enumerate(answers)
        ]
    )


def test_a_good_answer_gives_no_tips() -> None:
    assert _tips((0, {})) == []
    assert live_tips([]) == []


def test_a_habit_in_the_last_answer_is_a_tip_and_a_moment_is_not() -> None:
    slouch = {"posture": "slouching"}
    assert _tips((12, slouch)) == ["SLOUCHING"]
    assert _tips((2, slouch)) == []
    assert _tips((12, slouch), (0, {})) == [], "put right since"


def test_the_commonest_comes_first_and_there_are_never_many() -> None:
    slouch, busy = {"posture": "slouching"}, {"background": "distracting"}
    both = [*_photos(6, **slouch), *_photos(12, **busy)]
    assert live_tips([_answer(0, *both)]) == ["BACKGROUND_BUSY", "SLOUCHING"]
    everything = {
        **slouch,
        **busy,
        "camera_height": "below_eye_level",
        "lighting": "uneven",
        "distractions": ["phone_in_hand", "eating_or_drinking"],
    }
    assert len(_tips((18, everything))) == 3


def test_somebody_too_far_back_for_the_students_own_device_is_a_tip() -> None:
    other = {"real_people": "two_or_more"}
    assert _tips((2, other)) == ["SOMEONE_ELSE"]
    assert _tips((1, other)) == []


def test_what_cannot_be_changed_now_waits_for_the_report() -> None:
    assert _tips((18, {"attire": "not_ready"})) == []


# --- the words ----------------------------------------------------------------------------
def test_every_tip_is_short_and_says_nothing_of_photos() -> None:
    assert set(copy.LIVE_TIPS) == set(LIVE_TIP_CODES) | {"SOMEONE_ELSE"}
    assert set(LIVE_TIP_CODES) < set(copy.ISSUES)
    for words in copy.LIVE_TIPS.values():
        assert 10 < len(words) <= 80 and words.endswith("."), words
        assert not re.search(r"photo|image|frame|picture", words, re.IGNORECASE)


def test_every_issue_and_flag_has_its_words() -> None:
    assert {i.code for a in AREAS for i in a.issues} == set(copy.ISSUES)
    assert {a.code for a in AREAS} == set(copy.AREA_LABELS)
    for advice in copy.ISSUES.values():
        assert advice.seen and advice.why.endswith(".") and advice.fix.endswith(".")


def test_the_consent_is_a_placeholder_until_counsel_reads_it() -> None:
    assert copy.VIDEO_CONSENT_VERSION.startswith("placeholder-")
    assert len(copy.CONSENT_CONFIRMATIONS) == 2
    assert "18 or older" in copy.CONSENT_CONFIRMATIONS[0]
    said = " ".join(copy.CONSENT_STATEMENTS)
    for needed in ("recorded by the camera", "sent to OpenAI", "30 days", "We delete", "stays on"):
        assert needed in said


def test_a_student_is_told_of_a_recording_and_never_of_photos() -> None:
    """The client's words (2026-12-24)."""
    advice = [line for a in copy.ISSUES.values() for line in (a.seen, a.why, a.fix)]
    everything = [*copy.CONSENT_STATEMENTS, *copy.CONSENT_CONFIRMATIONS, *copy.NOTICED.values()]
    assert "I agree to being recorded" in copy.CONSENT_CONFIRMATIONS[1]
    assert not re.search(r"photo|snapshot", " ".join([*everything, *advice]), re.IGNORECASE)


def test_the_switch_is_strict() -> None:
    assert video_enabled_from_config({"enabled": True}) is True
    for bad in (None, {}, {"enabled": "yes"}, {"enabled": True, "more": 1}, True):
        with pytest.raises(ValueError):
            video_enabled_from_config(bad)
