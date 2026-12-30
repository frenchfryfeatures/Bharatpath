"""Stand-ins for the mock interview's models and voice, for tests and nothing else.

A candidate's questions, transcripts, feedback, spoken questions and camera
notes come from the real provider or from nobody (the user, 2026-12-23), so these live here,
where no setting can reach them, and `tests/invariants/test_no_stand_ins.py`
fails if one comes back into `app/`. Each is deterministic from what it is
given, so a test can predict a report.
"""

from __future__ import annotations

import hashlib
import io
import wave
from collections.abc import Sequence
from typing import Any, Final

from app.modules.interview.bank import DIMENSIONS, RATING_MAX
from app.modules.interview.domain import KIND_FOLLOW_UP, KIND_NEW_TOPIC, KIND_OPENING
from app.modules.interview.evaluation import AnswerForEvaluation, Transcript
from app.modules.interview.questions import QuestionContext
from app.modules.interview.speech import Speech
from app.modules.interview.vision import Photo, VisionReply

#: An answer of this many bytes or fewer is heard as silence, which is how a
#: test reaches the `no_speech` path through real stored audio.
SILENCE_MAX_BYTES: Final = 2048

#: `FakeSpeaker`'s silence: 16 kHz mono 16-bit, half a second.
_RATE: Final = 16_000
_SECONDS: Final = 0.5


class FakeQuestionWriter:
    """A question derived from a hash of what it was shown, so it differs
    between sessions and positions and never between runs. Follows up when the
    previous answer was transcribed."""

    name = "test"
    model_id = "test-questioner"
    prompt_version = "test-1"

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        seed = "|".join(
            (
                str(context.session_number),
                str(context.index),
                context.resume_text or "",
                *context.earlier_questions,
                *(q.prompt for q in context.this_session),
            )
        )
        digest = hashlib.sha256(seed.encode()).hexdigest()[:10]
        if context.index == 0:
            kind = KIND_OPENING
        elif context.this_session and context.this_session[-1].transcript:
            kind = KIND_FOLLOW_UP
        else:
            kind = KIND_NEW_TOPIC
        return {
            "kind": kind,
            "prompt": f"Test question {context.index + 1} ({digest}): describe some of your work.",
            "looking_for": "Test guidance: one specific example, your own part, and what happened.",
        }


class FakeTranscriber:
    """Turns bytes into a stable pseudo-transcript. An answer at or under
    `SILENCE_MAX_BYTES` is heard as silence."""

    name = "test"
    version = "test-1"

    async def transcribe(self, *, audio: bytes, mime: str) -> Transcript:
        if len(audio) <= SILENCE_MAX_BYTES:
            return Transcript(text="", language=None)
        digest = hashlib.sha256(audio).hexdigest()[:12]
        return Transcript(text=f"[test transcript {digest}, {len(audio)} bytes]", language="en")


class FakeEvaluator:
    """Ratings derived from each transcript's hash, so they vary between
    answers and never between runs."""

    name = "test"
    model_id = "test-evaluator"
    prompt_version = "test-2"

    async def evaluate(self, *, answers: list[AnswerForEvaluation]) -> dict[str, Any]:
        note = "Test feedback."
        questions = []
        for answer in answers:
            digest = hashlib.sha256(answer.transcript.encode()).digest()
            ratings = {d.code: digest[i] % (RATING_MAX + 1) for i, d in enumerate(DIMENSIONS)}
            questions.append(
                {
                    "question_code": answer.question_code,
                    "ratings": ratings,
                    "comment": note,
                }
            )
        return {
            "questions": questions,
            "coaching": {
                "summary": note,
                "dimensions": {
                    d.code: {"question_codes": [answers[0].question_code], "observation": note}
                    for d in DIMENSIONS
                },
                "strengths": [],
                "priorities": [
                    {"question_codes": [a.question_code for a in answers], "observation": note}
                ],
                "practice_plan": [note] * 3,
                "answers": [
                    {
                        "question_code": a.question_code,
                        "evidence": a.transcript[:80],
                        "strength": None,
                        "gap": None,
                        "interviewer_perspective": note,
                        "next_step": note,
                        "improved_answer": note,
                        "follow_up": note,
                        "star": None,
                        "role_skills": [],
                    }
                    for a in answers
                ],
            },
        }


class FakeSpeaker:
    """Half a second of silence, as a real WAV file. The same for any text."""

    name = "test"
    version = "test-1"

    async def speak(self, *, text: str, language: str) -> Speech:
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as out:
            out.setnchannels(1)
            out.setsampwidth(2)
            out.setframerate(_RATE)
            out.writeframes(b"\x00\x00" * int(_RATE * _SECONDS))
        return Speech(audio=buffer.getvalue(), mime="audio/wav")


class FakeLooker:
    """Describes every photo the same way: fine, but with a window behind the
    student, so a report has something to show."""

    name = "test"
    model_id = "test-vision"
    prompt_version = "test-1"

    async def describe(self, *, photos: Sequence[Photo]) -> VisionReply:
        return VisionReply(
            {
                "photos": [
                    {
                        "photo_id": photo.photo_id,
                        "unusable_reason": "none",
                        "other_faces": "none",
                        "real_people": "one",
                        "posture": "upright",
                        "facing": "towards_camera",
                        "eyes": "towards_screen",
                        "framing": "good",
                        "camera_height": "eye_level",
                        "lighting": "bright_behind",
                        "background": "tidy",
                        "attire": "ready",
                        "distractions": [],
                        "detail": "Bright window behind the chair",
                        "confidence": "high",
                    }
                    for photo in photos
                ]
            }
        )


class FakeReviewer:
    """The hiring team's feedback, from what it was given. `replies` are used
    first, so a test can have it answer badly; `asked` keeps every call."""

    name = "test"
    model_id = "test-reviewer"
    prompt_version = "test-1"

    def __init__(self, *replies: Any) -> None:
        self.replies = list(replies)
        self.asked: list[dict[str, Any]] = []

    async def review(self, *, job: Any, answers: list[Any], correction: str | None) -> Any:
        self.asked.append({"job": job, "answers": answers, "correction": correction})
        reply = self.replies.pop(0) if self.replies else self.good(answers)
        if isinstance(reply, Exception):
            raise reply
        return reply

    @staticmethod
    def good(answers: list[Any], note: str = "Test feedback.") -> dict[str, Any]:
        first = answers[0].question_code
        return {
            "questions": [
                {
                    "question_code": a.question_code,
                    "ratings": {d.code: 3 for d in DIMENSIONS},
                    "comment": note,
                }
                for a in answers
            ],
            "feedback": {
                "summary": note,
                "dimensions": {
                    d.code: {"question_codes": [first], "observation": note} for d in DIMENSIONS
                },
                "strengths": [{"question_codes": [first], "observation": note}],
                "to_explore": [],
                "answers": [
                    {
                        "question_code": a.question_code,
                        "evidence": a.transcript[:40],
                        "strength": note,
                        "gap": None,
                        "what_it_shows": note,
                        "follow_up": note,
                        "star": None,
                        "role_skills": [],
                    }
                    for a in answers
                ],
            },
        }
