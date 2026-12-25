"""interview - every word a student reads about the camera

Kept apart from the rules (`visual_domain.py`) so it can be reviewed as text.
**The advice is written here, not by a model**: it stays kind and consistent,
and it cannot comment on how somebody looks. The model adds at most a few words
about the room (`visual_domain.safe_detail`).

**The consent is ours, not counsel's** -- its version starts `placeholder-`, as
the college consents do. Changing a line means a new version, and everyone
agrees again.

**"I am 18 or older" is the client's decision** (2026-12-23): video is for
adults, audio is open to everyone. It is a declaration inside a consent, not a
field about a person. Nothing stores or asks for an age (invariant 5).

**A student is told they are recorded, never that photos are taken** (the
client, 2026-12-24). What may not be dropped while saying so: that the camera
records them, that what it records goes to OpenAI, how long OpenAI may keep it,
and when we delete it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final

from app.modules.interview.visual_domain import (
    PHOTOS_KEPT_HOURS,
    AreaFeedback,
    CameraFeedback,
    IssueSeen,
)

VIDEO_CONSENT_VERSION: Final = "placeholder-4-2026-12-24"

CONSENT_STATEMENTS: Final = (
    "Video interviews are for people aged 18 or older. Audio interviews are open to everyone.",
    "You are recorded by the camera and the microphone while you answer.",
    "What the camera records is sent to OpenAI, an AI company, which describes your setting, "
    "posture, presentation and where you look. OpenAI may keep a copy for up to 30 days to check "
    "for misuse.",
    f"We delete the camera recording as soon as it is reviewed, and always within "
    f"{PHOTOS_KEPT_HOURS} hours.",
    "Only you see the camera feedback. It does not change your Bharatpath Score, and employers and "
    "colleges never see it.",
    "The camera stays on for the whole interview.",
)
CONSENT_CONFIRMATIONS: Final = (
    "I am 18 or older",
    "I agree to being recorded and reviewed as described",
)

PRACTICE: Final = {
    "SETTING": (
        "Record a 20-second introduction facing a window. Check that both "
        "eyes are lit and the background stays still."
    ),
    "FRAMING": (
        "Place the lens at eye level, then lean forward as you would when "
        "speaking. Keep your head and shoulders in view throughout."
    ),
    "POSTURE": (
        "Practise a full answer with both feet supported. Relax your "
        "shoulders and return to an upright position at each pause."
    ),
    "EYE_CONTACT": (
        "Put three keywords beside the lens. Glance at one between ideas, "
        "then deliver the next sentence towards the camera."
    ),
    "PRESENTATION": (
        "Rehearse your opening and closing lines. Keep your hands clear of "
        "your face and move distracting objects out of reach."
    ),
}


def evidence_text(area: AreaFeedback) -> str:
    count = len(area.question_indexes)
    if not area.level:
        return f"Usable evidence from {count} answers. Too little to judge this consistently."
    coverage = f"Reviewed {area.samples} camera checks across {count} answers."
    if not area.issues:
        return coverage + " No recurring issue stood out."
    return coverage


def frequency_text(issue: IssueSeen, area: AreaFeedback) -> str:
    return (
        f"Seen in {issue.occurrences} of {area.samples} usable checks across "
        f"{len(issue.question_indexes)} answers."
    )


AREA_LABELS: Final = {
    "SETTING": "Light and background",
    "FRAMING": "Framing",
    "POSTURE": "Posture",
    "EYE_CONTACT": "Looking at the camera",
    "PRESENTATION": "Presentation",
}


@dataclass(frozen=True, slots=True)
class Advice:
    #: Followed by " in Q1 and Q3."
    seen: str
    why: str
    fix: str


ISSUES: Final[dict[str, Advice]] = {
    "LIGHT_BEHIND": Advice(
        "There was a bright light or window behind you",
        "The interviewer sees a dark outline instead of your face.",
        "Turn around so the window or lamp is in front of you.",
    ),
    "LIGHT_DIM": Advice(
        "The room was too dark to see you clearly",
        "People connect with a face they can see, and a dark picture looks unprepared.",
        "Sit facing a window, or put a lamp behind the camera.",
    ),
    "LIGHT_UNEVEN": Advice(
        "One side of the picture was much darker than the other",
        "Strong shadows are distracting and hide your expressions.",
        "Turn until the light falls evenly from the front.",
    ),
    "BACKGROUND_BUSY": Advice(
        "The background drew attention away from you",
        "The interviewer's eye goes to clutter or movement, not to your answer.",
        "Sit in front of a plain wall, or clear what is behind you.",
    ),
    "CAMERA_LOW": Advice(
        "The camera was below your eyes",
        "It looks as if you are looking down at the interviewer.",
        "Raise the phone or laptop on a few books until the lens is level with your eyes.",
    ),
    "CAMERA_HIGH": Advice(
        "The camera was above your eyes",
        "You look small and far below the interviewer.",
        "Lower the camera, or raise your chair, until the lens is level with your eyes.",
    ),
    "TOO_CLOSE": Advice(
        "You were very close to the camera",
        "It feels crowded, and your hands and shoulders cannot be seen.",
        "Move back until your head and shoulders are in the picture.",
    ),
    "TOO_FAR": Advice(
        "You were far from the camera",
        "Your face is too small to connect with.",
        "Move closer until your head and shoulders fill most of the picture.",
    ),
    "CUT_OFF": Advice(
        "You were partly outside the picture",
        "It looks careless, and the interviewer loses sight of you.",
        "Centre yourself before you start, and leave a little space above your head.",
    ),
    "LEANING_BACK": Advice(
        "You were leaning back or lying down",
        "It reads as casual, and your voice carries less.",
        "Sit on a chair with both feet on the floor.",
    ),
    "SLOUCHING": Advice(
        "You were slouching",
        "Sitting upright looks alert and makes your voice stronger.",
        "Sit towards the front of the chair and let your shoulders drop back.",
    ),
    "READING_NOTES": Advice(
        "You looked down as if reading notes",
        "Reading makes an answer sound memorised, and you lose the interviewer.",
        "Keep three key words on a card beside the lens instead of full notes.",
    ),
    "EYES_HIDDEN": Advice(
        "Your hand was over your eyes",
        "The interviewer cannot see where you are looking, and loses contact with you.",
        "Rest your hands on the table or in your lap, away from your face.",
    ),
    "EYES_AWAY": Advice(
        "Your eyes were on something other than the screen",
        "An interviewer may think you are cheating or reading out answers, even when you are "
        "only thinking.",
        "Look at the lens while you speak. To think, pause for a moment, then look back.",
    ),
    "LOOKING_AWAY": Advice(
        "You were turned away from the camera",
        "The interviewer may think you are reading or distracted.",
        "Look at the lens for your main point. A small sticker beside it helps.",
    ),
    "CLOTHES_CASUAL": Advice(
        "Your clothes looked like home wear",
        "Dressing for the job shows you take it seriously.",
        "Wear what you would wear if you were meeting the interviewer in person.",
    ),
    "PHONE_IN_HAND": Advice(
        "A phone was in your hand",
        "It looks as if your attention is somewhere else.",
        "Put it down, out of reach, before you start.",
    ),
    "EATING": Advice(
        "You were eating or drinking",
        "It is hard to follow an answer, and it looks informal.",
        "Finish before you start. Keep water nearby for the breaks.",
    ),
    "MOUTH_COVERED": Advice(
        "Your hand was over your mouth",
        "It muffles your voice and hides your face.",
        "Rest your hands on the table or in your lap.",
    ),
}

#: Said during the interview, about an earlier answer. Short enough to read at a
#: glance, and nothing the student cannot do now or before the next question.
LIVE_TIPS: Final = {
    "SOMEONE_ELSE": "Someone else could be seen earlier. Ask them to step out for now.",
    "EYES_HIDDEN": "Your hand was over your eyes earlier. Rest it on the table.",
    "SLOUCHING": "You were slouching earlier. Sit tall and let your shoulders drop.",
    "LEANING_BACK": "You were leaning back earlier. Sit up, with your feet on the floor.",
    "READING_NOTES": "It looked as if you were reading. Glance down, then look up to speak.",
    "EYES_AWAY": "Your eyes were off the screen earlier. Look at the lens as you speak.",
    "MOUTH_COVERED": "Keep your hand away from your mouth, so every word is clear.",
    "PHONE_IN_HAND": "Put down what is in your hand. It draws attention away from you.",
    "EATING": "Leave food and drink for the break between questions.",
    "BACKGROUND_BUSY": "Things behind you draw the eye. Clear them before the next question.",
    "CAMERA_LOW": "Your camera is below your eyes. Raise it before the next question.",
    "CAMERA_HIGH": "Your camera is above your eyes. Lower it before the next question.",
    "LIGHT_UNEVEN": "One side of you is in shadow. Turn a little towards the light.",
}

#: Observations, so they say what was in the picture and nothing about why.
NOTICED: Final = {
    "ANOTHER_PERSON": "Another person appeared in the picture",
    "RECLINING": "You were lying down or leaning far back",
    "OUT_OF_FRAME": "You were out of the picture for a while",
    "CAMERA_OFF": "The camera was off or covered for a while",
}


def in_questions(indexes: tuple[int, ...]) -> str:
    names = [f"Q{index + 1}" for index in indexes]
    if len(names) < 2:
        return "".join(names)
    return f"{', '.join(names[:-1])} and {names[-1]}"


def noticed_text(code: str, indexes: tuple[int, ...]) -> str:
    return f"{NOTICED[code]} in {in_questions(indexes)}."


def seen_text(code: str, indexes: tuple[int, ...]) -> str:
    return f"{ISSUES[code].seen} in {in_questions(indexes)}."


def top_fix(feedback: CameraFeedback) -> str | None:
    """The one thing to change first: the worst area's most common issue."""
    for level in ("FOCUS_AREA", "DEVELOPING"):
        for area in feedback.areas:
            if area.level == level and area.issues:
                return ISSUES[area.issues[0].code].fix
    return None
