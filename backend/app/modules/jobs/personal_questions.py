"""jobs - questions an employer may not ask an applicant (invariant 5).

Pure, and on its own so that anything else an employer writes for applicants
(`ai_interviews`) is held to the same words as a screening question.
"""

from __future__ import annotations

import re

#: A screening question about age or gender, in English, romanised Hindi or
#: Devanagari. Whole words for the Latin script; Devanagari is matched as a
#: substring, because its vowel signs are not word characters to `\b`.
#: Deliberately narrow (no "man"/"men": "man-hours" is a fair question), so a
#: refusal is always about the person and never about the work.
_PERSONAL_LATIN = re.compile(
    r"\b(age|aged|ages|how\s+old|years?\s+old|birth\w*|born|d\.?o\.?b|"
    r"gender|sex|male|males|female|females|woman|women|transgender|"
    r"umar|umr|umra|ladka|ladki)\b",
    re.IGNORECASE,
)
#: Escaped so the source stays ASCII: umra, umar, aayu (age), janm (birth),
#: ling (gender), mahila (woman), purush (man).
_PERSONAL_DEVANAGARI = (
    "\u0909\u092e\u094d\u0930",
    "\u0909\u092e\u0930",
    "\u0906\u092f\u0941",
    "\u091c\u0928\u094d\u092e",
    "\u0932\u093f\u0902\u0917",
    "\u092e\u0939\u093f\u0932\u093e",
    "\u092a\u0941\u0930\u0941\u0937",
)


def asks_about_age_or_gender(text: str) -> bool:
    return bool(_PERSONAL_LATIN.search(text)) or any(w in text for w in _PERSONAL_DEVANAGARI)
