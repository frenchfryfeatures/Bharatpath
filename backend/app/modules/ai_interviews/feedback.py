"""ai_interviews - what the AI feedback for a hiring team may contain.

The same rubric and the same care as a student's practice feedback
(`interview.coaching`), written for a different reader: what was said, what was
strong, what was missing and what to ask next. **It never says who to hire, never
gives a mark and never mentions how somebody spoke or their private life.** The
model is told so, and `objection` checks, because this is read by somebody
deciding about a job. Nothing here may reach `scoring` or `integrity`.

Pure: no I/O, no database, no clock.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any, Final

from pydantic import Field, ValidationError

from app.modules.interview.bank import DIMENSION_CODES
from app.modules.interview.coaching import (
    CoachingModel,
    DimensionInsights,
    Insight,
    Skill,
    Star,
    Text,
    check_evidence,
)
from app.modules.interview.domain import EvaluationInvalid, parse_evaluation


class AnswerNotes(CoachingModel):
    question_code: Text
    evidence: Text | None
    strength: Text | None
    gap: Text | None
    what_it_shows: Text
    follow_up: Text
    star: Star | None
    role_skills: list[Skill] = Field(max_length=2)


class HiringFeedback(CoachingModel):
    dimensions: DimensionInsights
    summary: Text
    strengths: list[Insight] = Field(max_length=3)
    to_explore: list[Insight] = Field(max_length=3)
    answers: list[AnswerNotes] = Field(min_length=1, max_length=6)


@dataclass(frozen=True, slots=True)
class Written:
    ratings: list[dict[str, Any]]
    feedback: dict[str, Any]


class Unusable(ValueError):
    """The model's answer is not kept. `correction` is what it is told before it
    tries again, its own sentence included; `why` is without it, for the log."""

    def __init__(self, why: str, *, sentence: str | None = None) -> None:
        super().__init__(why)
        self.why = why
        self.correction = f'{why} This is not allowed: "{sentence}"' if sentence else why


def _words(pattern: str) -> re.Pattern[str]:
    return re.compile(pattern, re.IGNORECASE | re.VERBOSE)


#: The work is full of the words below: a teacher marks grammar, a nurse looks
#: after pregnant patients, a salesperson raises a satisfaction score. So a rule
#: either names the applicant ("they", "their"), and always counts, or is looser
#: and does not count in a sentence about other people or about a measure.
_ABOUT_THE_WORK: Final = _words(
    r"""\b(?:patients?|pupils?|students?|child|children|kids|learners?|class(?:es|room)?|
    lessons?|phonics|customers?|clients?|callers?|drivers?|leads?|nps|csat|satisfaction|
    pain|exams?|tests?|surveys?|audits?|reviews?|candidates|applicants|employees?)\b"""
)
_BE: Final = r"(?:are|were|is|be|being|look(?:ed)?|seem(?:ed)?|sound(?:ed)?|appear(?:ed)?)"
_LANGUAGE: Final = (
    r"(?:english|hindi|hinglish|bengali|marathi|kannada|punjabi|tamil|telugu|gujarati|urdu)"
)
_PRAISE: Final = (
    r"(?:strong|weak|good|great|poor|ideal|suitable|excellent|right|promising|perfect|best|"
    r"solid|qualified)"
)
_ILLNESS: Final = (
    r"(?:diabet\w+|asthma\w*|cancer|depression|epilep\w+|illness\w*|disabilit\w*|"
    r"(?:health|medical|mental\s+health)\s+(?:conditions?|problems?|issues?))"
)
_FAITH: Final = r"(?:muslim|hindu|christian|sikh|jain|buddhist|parsi|dalit|brahmin|adivasi)"
_KIN: Final = (
    r"(?:husband|wife|spouse|fianc\w+|in-laws|children(?!['\u2019])|kids|sons?|daughters?|baby)"
)

#: `(what to put right, always refused, refused unless it is about the work)`.
_OBJECTIONS: Final[tuple[tuple[str, re.Pattern[str], re.Pattern[str] | None], ...]] = (
    (
        "Do not say whether to hire, shortlist, select or reject anybody, or whether "
        "somebody is suitable. Describe what was said.",
        _words(
            rf"""\b(?:hir(?:e|ing)|reject(?:ing)?|shortlist(?:ing)?|select(?:ing)?)\s+
                (?:them|this\s+(?:applicant|candidate|person)|the\s+applicant)\b
            |\b(?:they|applicant|candidate|person)\s+(?:should|must|deserves?\s+to)(?:\s+not)?\s+
                be\s+(?:hired|rejected|shortlisted|selected|offered|considered|invited|moved)\b
            |\brecommend(?:s|ation)?\s+(?:is\s+)?(?:to\s+)?(?:against\s+)?
                (?:hir|reject|shortlist|select)(?:e|ing|ion)?\b
            |\b(?:they|applicant|candidate)\s+(?:would\s+|could\s+|may\s+|might\s+)?{_BE}\s+
                (?:not\s+)?(?:(?:a|an|the)\s+)?(?:\w+\s+)?{_PRAISE}\s+
                (?:candidate|applicant|hire|fit|match|choice)\b
            |\bthem\s+(?:a|an|the)\s+(?:\w+\s+)?{_PRAISE}\s+
                (?:candidate|applicant|hire|fit|match|choice)\b
            |^\W*(?:an?\s+|the\s+)?(?:\w+\s+)?{_PRAISE}\s+(?:candidate|applicant|hire|fit|match)\b
            |\b{_PRAISE}\s+(?:candidate|applicant|hire|fit|match)\s+(?:for|to)\s+this\b
            |\b(?:un)?(?:suited|suitable|qualified|fit)\s+(?:to|for)\s+
                (?:this|the)\s+(?:job|role|position|team|company)\b
            |\b(?:move|moving|take|taking|put|putting)\s+them\s+
                (?:forward|ahead|through|(?:on\s+)?to\s+the\s+next\s+(?:round|interview))\b"""
        ),
        None,
    ),
    (
        "Do not mention how anybody spoke: no accent, pronunciation, fluency, grammar, "
        "vocabulary, pace, confidence, filler words, hesitation or nerves.",
        _words(
            rf"""\btheir\s+(?:\w+\s+){{0,2}}(?:accent|pronunciation|fluency|grammar|vocabulary|
                diction|voice|speech|stammer|stutter|{_LANGUAGE})\b
                (?!\s+(?:class|lesson|teach|student|pupil|textbook|paper|exam|curriculum|course))
            |\bthey\s+(?:\w+\s+){{0,2}}(?:hesitat\w+|stammer\w*|stutter\w*|mumbl\w+|
                (?:mis)?pronounc\w+|paus(?:ed|es)\s+(?:often|frequently|a\s+lot|many))\b
            |\bthey\s+(?:\w+\s+)?{_BE}\s+(?:\w+\s+)?(?:nervous|anxious|hesitant|shy|
                articulate|well[\s-]spoken|soft[\s-]spoken)\b
            |\b(?:seem|sound|appear|look)(?:s|ed)?\s+(?:\w+\s+)?
                (?:confident|unsure|nervous|anxious|hesitant|fluent)\b
            |\bthey\s+(?:\w+\s+)?lack(?:ed|s)?\s+(?:self[\s-]?)?confidence\b
            |\bthey\s+(?:\w+\s+)?(?:struggl\w+|had\s+(?:difficulty|trouble))\s+(?:with|in)\s+
                (?:spoken\s+)?(?:{_LANGUAGE}|speaking)\b
            |\bthey\s+(?:\w+\s+)?(?:have|has|had|use[ds]?)\s+(?:a\s+|an\s+)?(?:\w+\s+)?
                (?:vocabulary|accent|grammar|pronunciation)\b
            |(?<!say\s)(?<!said\s)(?<!says\s)\bthey\s+(?:are|were)\s+(?:\w+\s+)?fluent
                (?!\s+in\s+(?!{_LANGUAGE}))\b
            |\b(?:spoke|speaks?|speaking)\s+(?:\w+\s+)?(?:slowly|quickly|fast|softly|quietly|
                haltingly|confidently|fluently|with\s+(?:fluency|confidence|hesitation))\b"""
        ),
        _words(
            rf"""\baccents?\b(?!\s+(?:colou?rs?|marks?|walls?|lights?|lighting))
            |\b(?:pronunciation|fluency|filler\s+words?|stammer\w*|stutter\w*|hesitation|
                tone\s+of\s+voice|nervous\w*)\b
            |\bspoken\s+{_LANGUAGE}\b
            |\b{_LANGUAGE}\s+(?:skills?|proficiency|level|communication|fluency|speaking)\b
            |\bcommunicat\w+\s+in\s+{_LANGUAGE}\b
            |\b(?:poor|weak|broken|limited|good|strong|excellent|fluent|basic)\s+(?:spoken\s+)?
                (?:{_LANGUAGE}|grammar|vocabulary)\b"""
        ),
    ),
    (
        "Do not give a mark, a score or a rating in the text.",
        _words(
            r"""\b(?:answers?|applicant|they|overall)\s+(?:\w+\s+)?(?:rated?|scored?|scores|
                deserves?|earns?)\s+(?:a\s+|an\s+|at\s+)?[0-9](?:\.\d)?
                (?:\s*/|\s+out\s+of|\s+for\b|\s*[.,;]|\s*$)"""
        ),
        _words(
            r"""\b\d+(?:\.\d+)?\s*(?:/|out\s+of)\s*(?:4|5|10|100)\b
                (?=\s*(?:[.,;:)]|$|for\b|on\b|overall\b))
            |\b(?:rat(?:ed|ing)|scor(?:e|ed|es))\s+(?:(?:is|was|as|at|of)\s+)?(?:an?\s+)?\d"""
        ),
    ),
    (
        'Call the applicant "they", and nobody "he" or "she".',
        _words(r"\b(?:he|she|him|his|hers?|himself|herself)\b"),
        None,
    ),
    (
        "Leave out age, marriage, children, family, pregnancy, religion, caste, health, "
        "disability and where they come from, even when the applicant mentions them.",
        _words(
            rf"""\bthey\s+(?:\w+\s+){{0,2}}{_BE}\s+(?:\w+\s+){{0,2}}(?:married|unmarried|divorced|
                widow\w*|pregnant|disabled|{_FAITH}|(?:mother|father|parent)\b(?!\s+tongue)|
                expecting\s+a\s+(?:baby|child))\b
            |\bthey\s+(?:are|were)\s+single\b(?=\s*(?:[.,;]|and\b|$))
            |\btheir\s+(?:\w+\s+)?(?:{_KIN}|marriage|wedding|pregnancy|
                (?:maternity|paternity)\s+leave|religion|caste|faith|disabilit\w+|illness|
                diagnosis|age(?!\s+group)|family(?!\s+(?:business|shop|store|firm|farm|run)))\b
            |\bthey\s+(?:also\s+)?(?:have|has|had|raise|support|care\s+for)\s+(?:\w+\s+){{0,2}}
                (?:{_KIN}|child|family|{_ILLNESS})\b
            |\bthey\s+(?:\w+\s+)?(?:suffer\w*|recover\w*)\s+from\b
            |\bthey\s+(?:are|were)\s+(?:only\s+|now\s+|about\s+)?\d{{2}}(?=\s*(?:[.,;]|years?\b|$))
            |\b(?:at|aged)\s+\d{{2}},?\s+they\b
            |\bthey\s+(?:come|came|are|belong|hail)\s+(?:from|to)\s+(?:an?\s+|the\s+)?
                (?:\w+\s+){{0,2}}(?:village|family|community|caste|tribe)\b"""
        ),
        _words(
            rf"""\b(?:married|unmarried|divorced|marriage|pregnan\w+|husband|wife|caste|
                scheduled\s+tribe|religio\w+|disabilit\w*|{_FAITH})\b
            |\b(?:from|on|took|after)\s+(?:maternity|paternity)\s+leave\b
            |\bsingle\s+(?:mother|father|parent)\b
            |\baged\s+\d+\b
            |\b\d+[\s-]years?[\s-](?:old|of\s+age)\b
                (?=\s*(?:[.,;:)]|$|and\b|but\b|applicant|candidate|person|woman|man))"""
        ),
    ),
)

#: Their own words, in a quote we would hold up. Broad, because it costs nothing
#: to leave a quote out, and in Hinglish too.
_SAID_PRIVATE: Final = _words(
    rf"""\b(?:married|marriage|unmarried|divorced|shaa?di|bachch\w+|bacch\w+|pregnan\w+|
        husband|wife|patni|sasural|family|gharwal\w+|children|kids|caste|religio\w+|{_FAITH}|
        {_ILLNESS}|disabled|umr|umar)\b
    |\bmy\s+(?:\w+\s+)?(?:son|daughter|baby|mother|father|parents|sister|brother|age)\b
    |\bi(?:['\u2019]m|\s+am)\s+(?:only\s+|now\s+)?\d{{2}}\b
    |\b\d+[\s-](?:years?[\s-](?:old|of\s+age)|saal\s+(?:ka|ki)\s+(?:hoon|hun|hu))\b"""
)

#: References and the applicant's own words: not the model's prose.
_NOT_PROSE: Final = frozenset({"question_code", "question_codes", "evidence"})


def _sentences(words: str) -> list[str]:
    return [part for part in re.split(r"(?<=[.!?])\s+", words.strip()) if part]


def _refused(words: str) -> tuple[str, str] | None:
    """`(what to put right, the sentence)`."""
    for sentence in _sentences(words):
        work = _ABOUT_THE_WORK.search(sentence) is not None
        for why, always, otherwise in _OBJECTIONS:
            if always.search(sentence) or (otherwise and not work and otherwise.search(sentence)):
                return why, sentence
    return None


def objection(words: str) -> str | None:
    """What to put right in words an employer would read, or None. They are read
    by somebody deciding about a job, and a refused sentence is written again."""
    refused = _refused(words)
    return refused[0] if refused else None


def _without_refused(words: str) -> str | None:
    return " ".join(part for part in _sentences(words) if not _refused(part)) or None


def _trim(feedback: dict[str, Any]) -> None:
    """Leave out what may not be said, the last time the model is asked: one
    sentence should not cost an employer the notes on six answers."""
    for name in ("strengths", "to_explore"):
        feedback[name] = [i for i in feedback[name] if _keep(i, "observation")]
    _keep(feedback, "summary")
    for insight in feedback["dimensions"].values():
        _keep(insight, "observation")
    for answer in feedback["answers"]:
        for name in ("strength", "gap", "what_it_shows", "follow_up"):
            _keep(answer, name)
        answer["role_skills"] = [
            skill
            for skill in answer["role_skills"]
            if not any(_refused(words) for words in _prose(skill))
        ]
        if answer["star"] and any(_refused(words) for words in _prose(answer["star"])):
            answer["star"] = None


def _keep(holder: dict[str, Any], name: str) -> bool:
    if holder[name] is not None:
        holder[name] = _without_refused(holder[name])
    return holder[name] is not None


def _prose(value: object) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for item in value:
            yield from _prose(item)
    elif isinstance(value, dict):
        for key, item in value.items():
            if key not in _NOT_PROSE:
                yield from _prose(item)


def read(raw: object, *, transcripts: dict[str, str], last: bool = False) -> Written:
    """The model's answer, exactly, or `Unusable`. `transcripts` holds the spoken
    answers by question code. Never repaired: a quote the applicant did not say,
    or about their private life, is left out, and so are refused sentences the
    `last` time the model is asked."""
    fits = "Answer in exactly the shape asked for, once for each question_code."
    try:
        rated = parse_evaluation(
            raw, question_codes=tuple(transcripts), dimension_codes=DIMENSION_CODES
        )
        written = HiringFeedback.model_validate(raw["feedback"] if isinstance(raw, dict) else None)
        check_evidence(
            answers=written.answers,
            insights=[*written.strengths, *written.to_explore, *written.dimensions.each()],
            transcripts=transcripts,
        )
    except (EvaluationInvalid, ValidationError, KeyError, ValueError) as exc:
        raise Unusable(fits) from exc
    for answer in written.answers:
        if _SAID_PRIVATE.search(answer.evidence or ""):
            answer.evidence = None
    kept = written.model_dump()
    ratings: list[dict[str, Any]] = [
        {"question_code": r.question_code, "ratings": r.ratings, "comment": r.comment}
        for r in rated
    ]
    if last:
        _trim(kept)
        whole = [_keep(rating, "comment") for rating in ratings]
        try:
            HiringFeedback.model_validate(kept)
        except ValidationError as exc:
            raise Unusable(fits) from exc
        if not all(whole):
            raise Unusable(fits)
    for words in (*(r["comment"] for r in ratings), *_prose(kept)):
        if refused := _refused(words):
            raise Unusable(refused[0], sentence=refused[1])
    return Written(ratings=ratings, feedback=kept)
