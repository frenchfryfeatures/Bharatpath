"""Which catalogue option a CV's education text means, by cosine similarity.

Pure: no I/O. The resolver in `service.match_education` loads the options
and applies the result.

A CV says "Bachelor of Technology in Computer Science"; the catalogue says
qualification "Graduation (Bachelors)", course "B.Tech / B.E.",
specialization "Computer Science & Engineering". An exact name match (what
`validate_profile` does for typed answers) finds none of them, so every
prefilled CV used to land in Others, and the course and specialization under
that Others were filled with text the person then had to clear (2026-12-03).

Each text becomes a bag of features -- its words after `canonical` and the
character trigrams of each word -- and two texts are compared by the cosine
of those count vectors. `canonical` does the work a bag of letters cannot:
spelled-out degrees become their short forms, dots and spacing in "B. Tech"
disappear, and the words for each level of schooling become the catalogue's.
Trigrams then absorb what is left: "Electronics and Communication" against
"Electronics & Communication", "Mechanical Engg" against "Mechanical".

A match needs `MIN_SIMILARITY`, and a clear lead over the runner-up
(`MIN_MARGIN`): two equally plausible options are no answer, and a wrong
option is worse than Others because the person may not notice it.
"""

from __future__ import annotations

import functools
import math
import re
from collections import Counter
from collections.abc import Sequence
from typing import Final

#: Below this the best option is not taken as meant. Calibrated on the seed
#: catalogue in `tests/unit/test_education_matching.py`.
MIN_SIMILARITY: Final = 0.55
#: The best must lead the second best by this much.
MIN_MARGIN: Final = 0.05

#: Spelled-out degrees -> the short form the catalogue uses. Longest first,
#: so "master of business administration" is never read as "master".
_DEGREES: Final[tuple[tuple[str, str], ...]] = (
    ("post graduate diploma in management", "pgdm"),
    ("bachelor of computer applications", "bca"),
    ("master of computer applications", "mca"),
    ("bachelor of business administration", "bba"),
    ("master of business administration", "mba"),
    ("bachelor of technology", "btech"),
    ("master of technology", "mtech"),
    ("bachelor of engineering", "be"),
    ("master of engineering", "me"),
    ("bachelor of science", "bsc"),
    ("master of science", "msc"),
    ("bachelor of commerce", "bcom"),
    ("master of commerce", "mcom"),
    ("bachelor of arts", "ba"),
    ("master of arts", "ma"),
    ("bachelor of pharmacy", "bpharm"),
    ("master of pharmacy", "mpharm"),
    ("bachelor of education", "bed"),
    ("master of education", "med"),
    ("bachelor of architecture", "barch"),
    ("master of architecture", "march"),
    ("bachelor of design", "bdes"),
    ("master of design", "mdes"),
    ("bachelor of laws", "llb"),
    ("master of laws", "llm"),
    ("bachelor of social work", "bsw"),
    ("master of social work", "msw"),
    ("bachelor of fine arts", "bfa"),
    ("master of fine arts", "mfa"),
    ("bachelor of dental surgery", "bds"),
    ("doctor of philosophy", "phd"),
    ("chartered accountant", "ca"),
    ("company secretary", "cs"),
)

#: "b tech" / "m sc" (after dots are gone) -> "btech" / "msc".
_SPLIT_DEGREE: Final = re.compile(
    r"\b([bm])\s+(tech|sc|com|e|a|ed|pharm|arch|des|voc|plan|stat|lib|phil|ch|optom)\b"
)

#: Short degree forms, which can stand for a whole course phrase.
DEGREE_CODES: Final = frozenset(short for _, short in _DEGREES) | frozenset(
    prefix + suffix
    for prefix in "bm"
    for suffix in (
        "tech", "sc", "com", "e", "a", "ed", "pharm", "arch", "des", "voc",
        "plan", "stat", "lib", "phil", "ch", "optom",
    )
) | {"bca", "mca", "bba", "mba", "llb", "llm", "phd", "pgdm", "bds", "mbbs"}  # fmt: skip

#: The words for each level of schooling -> the catalogue's word for it.
#: Order matters: "senior secondary" before "secondary", "post graduate"
#: before "graduate".
_LEVELS: Final[tuple[tuple[str, str], ...]] = (
    (r"ph\s?d|doctorate|doctoral", "phd"),
    (r"post\s?graduat\w*|post\s?graduation|masters?|pg", "masters"),
    (r"under\s?graduat\w*|graduat\w*|bachelors?|ug", "bachelors"),
    (
        r"higher secondary|senior secondary|intermediate|hsc|puc|"
        r"class\s?(?:12|xii)|12th|xii|plus two",
        "12th",
    ),
    (r"secondary|matriculation|matric|ssc|sslc|class\s?(?:10|x)|10th", "10th"),
    (r"polytechnic|diploma", "diploma"),
    (r"vocational|iti", "iti"),
)

#: Subject abbreviations -> the catalogue's words for them.
_SUBJECTS: Final[tuple[tuple[str, str], ...]] = (
    ("cse", "computer science"),
    ("it", "information technology"),
    ("ece", "electronics communication"),
    ("eee", "electrical electronics"),
    ("eie", "electronics instrumentation"),
    (r"ai\s?(?:and\s?)?ml|aiml", "artificial intelligence machine learning"),
    ("mech", "mechanical"),
    ("iot", "internet things"),
)

#: Words that say nothing about which option is meant.
_STOPWORDS: Final = frozenset(
    {
        "of", "in", "and", "to", "on", "a", "an", "the", "with", "from", "for",
        "things", "degree", "course",
        "hons", "honours", "honors", "specialization", "specialisation",
        "major", "minor", "stream", "pass", "passed", "programme", "program",
        "engineering", "engg", "eng",
    }
)  # fmt: skip

#: Where a course text stops and its specialization starts:
#: "B.Tech in Mechanical", "B.Sc (Physics)", "MBA - Marketing", "B.Com, Accounts".
_COURSE_TAIL: Final = re.compile(r"\s+(?:in|with)\s+|\s*[(,:\-\u2013\u2014]\s*", re.IGNORECASE)


def canonical(text: str) -> list[str]:
    """The words of `text` that identify an option, in catalogue terms."""
    value = text.casefold().replace("&", " and ")
    value = re.sub(r"(?<=\w)\.(?=\w)", "", value)  # "b.tech" -> "btech", "m.sc" -> "msc"
    value = re.sub(r"[^\w+]+", " ", value).strip()
    value = _SPLIT_DEGREE.sub(r"\1\2", value)
    for phrase, short in _DEGREES:
        value = re.sub(rf"\b{phrase}\b", short, value)
    for pattern, word in _LEVELS:
        value = re.sub(rf"\b(?:{pattern})\b", word, value)
    for pattern, words in _SUBJECTS:
        value = re.sub(rf"\b(?:{pattern})\b", words, value)
    return [word for word in value.split() if word not in _STOPWORDS]


@functools.lru_cache(maxsize=4096)
def features(text: str) -> Counter[str]:
    """Words (weight 2) and their character trigrams (weight 1)."""
    out: Counter[str] = Counter()
    for word in canonical(text):
        out["w:" + word] += 2
        padded = f"#{word}#"
        for i in range(len(padded) - 2):
            out["c:" + padded[i : i + 3]] += 1
    return out


def cosine(a: Counter[str], b: Counter[str]) -> float:
    if not a or not b:
        return 0.0
    dot = sum(count * b[key] for key, count in a.items() if key in b)
    norm = math.sqrt(sum(v * v for v in a.values())) * math.sqrt(sum(v * v for v in b.values()))
    return dot / norm if norm else 0.0


def similarity(a: str, b: str) -> float:
    return cosine(features(a), features(b))


def best_match[T](text: str, options: Sequence[tuple[str, T]]) -> T | None:
    """The option `text` means, or None when no option is clearly meant.

    `options` pairs each option's name with what to return for it; the first
    of two equal names wins, so pass them in catalogue order.
    """
    target = features(text)
    if not target:
        return None
    scored = sorted(
        ((cosine(target, features(name)), index) for index, (name, _) in enumerate(options)),
        key=lambda pair: (-pair[0], pair[1]),
    )
    if not scored or scored[0][0] < MIN_SIMILARITY:
        return None
    runner_up = scored[1][0] if len(scored) > 1 else 0.0
    if scored[0][0] - runner_up < MIN_MARGIN:
        return None
    return options[scored[0][1]][1]


def course_readings(text: str) -> list[tuple[str, str]]:
    """Ways to read a CV's course phrase as (course, specialization guess).

    A CV writes the course and its subject as one phrase ("B.Tech in
    Mechanical Engineering", "BSc Computer Science"); the catalogue keeps
    them apart. Tried in order: the whole phrase, the part before a
    separator, and the first word once spelled-out degrees are short. The
    guess is used only when the CV gave no specialization of its own.
    """
    text = text.strip()
    if not text:
        return []
    readings = [(text, "")]
    parts = _COURSE_TAIL.split(text, maxsplit=1)
    if len(parts) > 1 and parts[0].strip():
        readings.append((parts[0].strip(), parts[1].strip(" )")))
    words = canonical(text)
    # Only a degree code may stand for the whole phrase: "BSc Computer
    # Science" is the B.Sc, but "Certificate in Studies" is not the course
    # Short-term Certificate.
    if len(words) > 1 and words[0] in DEGREE_CODES:
        readings.append((words[0], " ".join(words[1:])))
    return readings


def match_course[T](text: str, options: Sequence[tuple[str, T]]) -> tuple[T | None, str]:
    """The course `text` names among `options`, and a specialization guess.

    The first reading that matches decides the course. The guess is the
    first non-empty subject among the readings that name that same course,
    so "B.Tech CSE" (matched whole) still offers "computer science".
    """
    readings = course_readings(text)
    found: T | None = None
    for head, _ in readings:
        found = best_match(head, options)
        if found is not None:
            break
    if found is None:
        return None, ""
    for head, tail in readings:
        if tail and best_match(head, options) == found:
            return found, tail
    return found, ""
