"""ai_interviews - the words somebody agrees to.

**All of these are ours, not the client's and not counsel's**, and every version
starts `placeholder-` until they are (`blockers.md` E47).

What an employer is promised before paying is stored with their checkout, so a
change here never rewrites what somebody was sold. What a student agrees to is
named on their interview by version; a change to the words is a new version.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final

from app.modules.ai_interviews.domain import (
    ANSWER_SECONDS,
    INVITATION_DAYS,
    KEEP_AFTER_DECISION_DAYS,
    KEEP_AT_MOST_DAYS,
    KIND_AUDIO,
    KIND_VIDEO,
    KINDS,
    QUESTIONS,
)

_MINUTES: Final = ANSWER_SECONDS // 60


def package_terms(*, kind: str, seats: int, feedback: bool) -> tuple[str, ...]:
    """Shown before payment, and kept word for word with the checkout. `feedback`
    is whether it is being written now: nobody is sold what is switched off."""
    recorded = "video" if kind == KIND_VIDEO else "audio"
    return (
        f"{QUESTIONS} questions in each interview, answered on {recorded}, "
        f"up to {_MINUTES} minutes each.",
        f"{seats} interview seats for this job. An invitation holds a seat for "
        f"{INVITATION_DAYS} days and gives it back if the applicant never starts.",
        *(
            (
                "When an applicant finishes or their time runs out, AI writes feedback on the "
                "answers for you, in words and with no score. It can be wrong, so watch the "
                "answers before you decide.",
            )
            if feedback
            else ()
        ),
        "You can add Priority questions after payment. They are always asked and count "
        f"towards the {QUESTIONS}.",
        "The package belongs to this job and cannot be moved. You can buy more seats later, "
        "audio or video.",
        "Unused seats are not refunded.",
        f"Recordings{' and feedback' if feedback else ''} are deleted "
        f"{KEEP_AFTER_DECISION_DAYS} days after you decide or close the job, and never kept "
        f"longer than {KEEP_AT_MOST_DAYS} days.",
        "GST is added to the price.",
    )


# ---------------------------------------------------------------------------
# What a student agrees to
# ---------------------------------------------------------------------------
#: Bump with any change to the words below. An interview keeps the version it
#: was started under.
CONSENT_VERSION: Final = "placeholder-2-2026-12-30"


@dataclass(frozen=True, slots=True)
class Consent:
    kind: str
    version: str
    statements: tuple[str, ...]
    confirmations: tuple[str, ...]


def consent_version(kind: str) -> str:
    return f"{kind.lower()}-{CONSENT_VERSION}"


#: The wordings that tell the student an AI writes feedback for the employer. **An
#: interview started under any other never gets it**, and the database refuses the
#: first wording too (0067). A new wording that still says so is added here.
FEEDBACK_CONSENTS: Final = frozenset(
    f"{kind.lower()}-{version}" for kind in KINDS for version in ("placeholder-2-2026-12-30",)
)


def covers_feedback(version: str | None) -> bool:
    return version in FEEDBACK_CONSENTS


def consent(*, kind: str, company: str) -> Consent:
    """Asked for every interview, because each goes to a different company.

    "I am 18 or older" is a line somebody ticks, not a question about age:
    nothing asks for, checks or stores one (invariant 5), and audio is open to
    everyone."""
    video = kind == KIND_VIDEO
    recorded = "The camera and the microphone record" if video else "The microphone records"
    statements = [
        f"{recorded} you while you answer. The recording goes to {company} for this job.",
        f"The people who manage hiring at {company} can play it, and so can a few authorised "
        "Bharatpath staff. Each time it is opened, we keep a note of who did.",
        "The sound of your answers goes to Sarvam AI, a company in India, which turns it into "
        "text. That text, your resume without your contact details, and the job description go "
        "to OpenAI, which writes your next question. OpenAI may keep a copy for up to 30 days "
        "to check for misuse.",
        f"When you finish, or your 24 hours run out, OpenAI also writes feedback on your answers "
        f"for {company}: what you said, what was strong, what was missing and what they could "
        "ask you next. It gives no score. "
        f" It goes to {company} with your answers in text, and not to you.",
        f"AI can make mistakes. People at {company} decide about your application, and they are "
        "told to watch your answers first.",
        f"We delete the recording, the text and the feedback {KEEP_AFTER_DECISION_DAYS} days after "
        f"{company} decides on your application or closes the job, and never keep them longer than "
        f"{KEEP_AT_MOST_DAYS} days. If you withdraw your application or delete your account, they "
        "are deleted then.",
        "This interview does not change your Bharatpath Score.",
    ]
    if video:
        statements.insert(
            0,
            "Video interviews are for people aged 18 or older. You can choose audio instead, and "
            f"{company} will see that you answered in audio.",
        )
    return Consent(
        kind=kind,
        version=consent_version(kind),
        statements=tuple(statements),
        confirmations=(
            *(("I am 18 or older.",) if video else ()),
            f"I agree to being recorded, to {company} playing the recording, and to AI writing "
            f"feedback on my answers for {company}.",
        ),
    )


def consents(*, offered: str, company: str) -> tuple[Consent, ...]:
    kinds = (KIND_VIDEO, KIND_AUDIO) if offered == KIND_VIDEO else (KIND_AUDIO,)
    return tuple(consent(kind=kind, company=company) for kind in kinds)
