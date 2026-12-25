"""jobs - questions an employer may not ask an applicant (invariant 5).

Pure, and on its own so that anything else an employer writes for applicants
(`ai_interviews`) is held to the same words as a screening question.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence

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


#: The same questions put without those words (2026-12-24): "are you under
#: 30?", "are you married?", "are you a girl?". Asked only of a job being
#: saved (`save_problem`). An age is 14 to 70, in digits or in words, and
#: counts only straight after "are you" where the sentence stops: "over 20
#: people", "between 20 and 30 km" and "above 15 years of experience" go on,
#: and are about the work.
_AGE = (
    r"(?:1[4-9]|[2-6]\d|70|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty)"
    r"(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?)(?:\s*(?:years?|yrs?)\b)?"
)
_STOP = r"\s*(?:$|[?!;:)]|[.,](?!\d)|(?:and|or|as\s+o[nf]|now|today|currently|at\s+present)\b)"
#: Only the end of the sentence. After "do you have family", an "or", a comma or an
#: "in" leads on to "friends working with us" or to a city.
_END = r"\s*(?:$|[?!;)]|\.(?!\d))"
_WHEN = r"\s+(?:soon|recently|in|within|this|next|at)\b"
#: The leave itself, not the vacancy it opens.
_LEAVE = rf"(?:\s+leave\b(?!\s+(?:cover|vacancy|replacement)\b)|{_END})"
#: Hindi: "boy" or "girl", then any form of either, because the plurals are also
#: pupils and customers; and what follows when it is about one person: "are",
#: "am", "must be" and "or".
_LADKA = r"\u0932\u0921\u093c\u0915[\u093e\u0940]"
_LADKE = r"\u0932\u0921\u093c\u0915[\u0900-\u0963]*"
_HAIN_YA = (
    r"\s+(?:\u0939\u0948\u0902?|\u0939\u0942[\u0901\u0902]|\u0939\u094b(?:\u0928[\u093e\u0940\u0947])?"
    r"|\u092f\u093e)(?![\u0900-\u0963])"
)
_YOU_ARE = (
    r"\b(?:(?:are|r)\s+(?:you|u)|you(?:['\u2019]re|\s+are)|i(?:['\u2019]m|\s+am)|do\s+you\s+fall"
    r"|you\s+(?:must|should|have\s+to|need\s+to)\s+be"
    # "Have you cared for someone above 60?" is about a patient.
    r"|(?:candidates?|applicants?|(?:need|want|prefer|require|looking\s+for)\s+(?:someone|anyone))"
    r"(?:\s+(?:must|should|have\s+to|need\s+to)\s+be)?)"
    r"(?:\s+(?:currently|presently|still|now|already|not|newly|recently))*"
)
#: What follows "your husband or wife" when the question is whether they, or their
#: firm, work with this employer or a rival, which is a fair thing to ask. The two
#: have to stand close: "does he work, and is he happy with you here" is not that.
_WORKS_WITH_US = (
    r"(?:['\u2019]s)?(?:(?:,|\s+(?:or|and)\b|\s*/)\s*(?:(?:any|other|your|close|family)\s+)*"
    r"\w+(?:['\u2019]s)?)*,?\s+(?:(?:an?|also|currently|already|ever|been)\s+)*"
    r"(?:employe\w+|work\w*|own\w*|holds?|director|partner|shareholder|supplier|vendor|related"
    r"|associated|connected|firm|company|business|in(?=\s+(?:our|this)\b)"
    r"|ha(?:ve|s)\s+(?:(?:an?|any|some)\s+)?(?:business|shares?|stakes?|interests?|links?|ties))\b"
    r"(?:,?\s+[^\s,?.!]+){0,5}?,?\s+(?:here|us|ours?|compet\w+"
    r"|th(?:is|e)\s+(?:company|organi[sz]ation|firm|school|college))\b"
)
#: Copied, wording for wording, in the website's `job.schema.ts`, which marks the
#: question before anything is sent. One list of examples tests both.
_ABOUT_THE_PERSON = re.compile(
    rf"""
    # Age. A range is kept whole (the `+`), so "20 or 30 km" is never read as "20".
    (?:{_YOU_ARE}(?:\s+an?\s+\w+)?\s+
        (?:(?:under|below|over|above|(?:in\s+)?between|within|past|at\s+(?:least|most)|up\s*to
            |(?:young|old)er\s+than|(?:less|more)\s+than|max(?:imum)?|min(?:imum)?)\s+)?
      |\bhave\s+you\s+(?:already\s+)?(?:turned|crossed|completed|attained)\s+)
      {_AGE}(?:\s*(?:-|\u2013|to|and|or)\s*{_AGE})?+
      (?:\s*\+|\s+plus\b|\s+or\s+(?:older|younger|above|below|over|under|more|less)\b(?!\s+\d))?+
      {_STOP}
    |\bin\s+your\s+(?:(?:early|mid|late)[\s-]+)?
      (?:teens|twenties|thirties|forties|fifties|sixties|[2-6]0['\u2019]?s)\b
    |{_YOU_ARE}\s+(?:(?:a\s+)?young\b|a\s+(?:minor|teenager|senior\s+citizen){_STOP})
    |\baap\s+{_AGE}\s+(?:saal\s+)?se\s+
      (?:{_AGE}\s+(?:saal\s+)?ke\s+bee?ch|kam|zyada|upar|niche|neeche)\s+(?:ke\s+)?(?:hain|ho)\b
    # Marriage and family.
    |{_YOU_ARE}\s+(?:a\s+)?(?:un)?married\b
    |{_YOU_ARE}\s+(?:single|divorced|widowed|separated){_STOP}
    # "Currently engaged" is mostly about a job, and "expecting" about pay.
    |^\W*(?:are|r)\s+(?:you|u)\s+engaged\W*$
    |{_YOU_ARE}\s+engaged\s*(?:[,/]|\b(?:or|and|to\s+be)\b)\s*(?:(?:un)?married|single)\b
    |(?:^\W*|[.?!]\s*){_YOU_ARE}\s+expecting(?:\s+(?:now|today|currently|at\s+present))?{_END}
    |\bexpecting\s+(?:(?:a|your)\s+)?(?:baby|child)(?:{_END}|{_WHEN})
    |{_YOU_ARE}\s+a\s+(?:mother|father|parent|bachelor|housewife){_STOP}
    |\bmarital\s+status\b|\byour\s+marriage\b
    |\b(?:your|have\s+a)\s+(?:husband|wife)\b(?!{_WORKS_WITH_US})
    |\byou\s+(?:get|getting|got|be)\s+married\b|\bto\s+get\s+married\b
    |\b(?:to|you)\s+marry(?:{_STOP}|{_WHEN})
    |{_YOU_ARE}\s+pregnant\b|\b(?:been|get|getting|become)\s+pregnant\b
    |(?:{_YOU_ARE}|\bwere\s+you|\b(?:be|been|go|going|gone|went))\s+on\s+maternity{_LEAVE}
    |\b(?:take|taking|taken|took|need|planning)\s+maternity{_LEAVE}
    |\b(?:plan\w*|start\w*)\s+(?:(?:on|of|for)\s+)?(?:(?:a|your|any|small|young)\s+)*
      (?:family|baby|child|pregnancy|children|kids)(?:{_END}|{_WHEN})
    |\b(?:have|having|want)\s+(?:(?:a|your|any|small|young)\s+)*
      (?:family|baby|child|pregnancy|children|kids)
      # "Within our company" and "now working with us" go on to relatives.
      (?:{_END}|\s+now{_END}|\s+(?:soon|recently|at\s+home|(?:this|next)\s+(?:year|month)
        |(?:with)?in\s+(?:the\s+(?:next|near)|(?:an?|one|two|three|\d+)\s+(?:year|month)s?))\b)
    |\bhow\s+many\s+(?:children|kids)\s+do\s+you\s+have\s*(?:$|[?.!,])
    |\baap\s+(?:(?:un)?married|single|pregnant)\b
    # Gender.
    |{_YOU_ARE}\s+(?:an?\s+)?(?:(?:boy|girl)\b(?!['\u2019])|(?:man|lady|gentleman|guy){_STOP})
    |^\W*(?:boys?|girls?)\s*(?:or|/)\s*(?:boys?|girls?)\W*$
    # After "you" (or "I", in an answer) it is about their work: "do you coach girls only?"
    # After a school or a shop it is about who goes there, unless the job is named.
    |\b(?:role|job|post|position|vacancy|opening)\b[^.?!;]*\bis\s+
      (?:only\s+(?:for\s+)?(?:boys|girls|ladies|gents|men)
        |(?:for\s+)?(?:boys|girls|ladies|gents|men)\s+only){_STOP}
    |(?:^|[.?!;])(?:(?!\b(?:your?|u|i|schools?|colleges?|hostel|pg|gym|salon|parlou?r|clinic
      |coaching|batch|class|stores?|shop|showroom|customers?|clients?|students?)\b)[^.?!;])*
      (?:\b(?:boys|girls|ladies|gents|men)\s+only{_STOP}
      # "Only ladies boutiques" is a kind of shop, so what follows has to be about people.
      |\bonly\s+(?:for\s+)?(?:boys|girls|ladies|gents|men)(?:{_STOP}
        |\s+(?:can|could|may|should|must|need|are|will|would|who|that|to|with|without|from|between
          |under|below|over|above|in|at|on|for|of|as|having|living|candidates?|applicants?|staff
          |workers?|employees?|apply|allowed|required|preferred|wanted|needed|please)\b))
    # Hindi: married, "your marriage", pregnant.
    |\bsha+di[\s-]*shuda\b|\ba?vivahit\b|\baapk[ai]\s+(?:sha+di|vivah)\b|\bgarbhvati\b
    |\u0936\u093e\u0926\u0940\s*\u0936\u0941\u0926\u093e|\u0935\u093f\u0935\u093e\u0939\u093f\u0924
    |\u0906\u092a\u0915[\u0940\u093e]\s+(?:\u0936\u093e\u0926\u0940|\u0935\u093f\u0935\u093e\u0939)
    |\u0917\u0930\u094d\u092d\u0935\u0924\u0940
    # Hindi: "are you a boy", "boy or girl", "only (for) boys", then "boys (only)
    # wanted", "boys (only) apply" and "it is for boys".
    |{_LADKA}(?:{_HAIN_YA}|\s*/)|\u0906\u092a\s+\u0932\u0921\u093c\u0915\u0947{_HAIN_YA}
    |(?:\u0915\u0947\u0935\u0932|\u0938\u093f\u0930\u094d\u092b\u093c?)\s+{_LADKE}
      \s*(?:$|[?!.,\u0964]|\u0939\u0940|\u0915\u0947\s+\u0932\u093f)
    |{_LADKE}\s+(?:(?:\u0939\u0940|\u0939\u094b\u0928[\u093e\u0940\u0947])\s+)*(?:\u091a\u093e\u0939\u093f
      |\u0906\u0935\u0947\u0926\u0928|\u0915\u0947\s+\u0932\u093f\u090f\s+(?:\u0939\u0940\s+)?\u0939\u0948)
    """,
    re.IGNORECASE | re.VERBOSE,
)
#: The same, offered as an answer to pick.
_PERSONAL_ANSWER = re.compile(
    rf"boy|girl|man|lady|gent|gentleman|(?:un)?married|divorced|widow(?:ed|er)?|{_LADKA}",
    re.IGNORECASE,
)
#: These are also what a shop calls its customers, so they count only when no
#: other kind is offered: "Men / Kids" is about the shop. "Both" is no kind.
_GROUP_ANSWER = re.compile(
    rf"(?:only\s+)?(?:boys|girls|men|ladies|gents|gentlemen|{_LADKE})(?:\s+only)?", re.IGNORECASE
)
_ANY_GROUP = re.compile(
    r"both|all|any(?:one|body)?|either|others?|none|n/?a|not\s+applicable"
    r"|.*\bnot\s+(?:to\s+)?(?:say|tell|answer|share)"
    r"|\u0926\u094b\u0928\u094b\u0902|\u0915\u094b\u0908\s+\u092d\u0940|\u0905\u0928\u094d\u092f",
    re.IGNORECASE,
)


def asks_about_the_person(question: str, options: Sequence[str] = ()) -> bool:
    # One spelling of a letter that can be typed as one character or two.
    texts = [unicodedata.normalize("NFC", t) for t in (question, *options)]
    answers = [t.strip() for t in texts[1:]]
    groups = [t for t in answers if not _ANY_GROUP.fullmatch(t)]
    sentences = [texts[0], *(t for t in answers if not _GROUP_ANSWER.fullmatch(t))]
    return (
        any(_ABOUT_THE_PERSON.search(t) for t in sentences)
        or any(_PERSONAL_ANSWER.fullmatch(t) for t in answers)
        or (bool(groups) and all(_GROUP_ANSWER.fullmatch(t) for t in groups))
    )
