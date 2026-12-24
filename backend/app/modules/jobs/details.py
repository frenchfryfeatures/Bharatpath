"""jobs - the posting's long form, beside the columns that are searched.

A job's title, description, skills, location, work mode, minimum experience,
salary range and threshold are columns: the board filters on them, the search
document indexes them, and the database holds rules about them. Everything
else an employer writes on a posting -- openings, responsibilities,
qualifications, education, interview rounds, screening questions -- is read
whole and shown whole, so it is one validated JSONB document, `jobs.details`.

**Strict on shape, lenient on presence.** Every key is optional here, so an
older client that sends no `details` still creates a valid job, and every
value that *is* sent is checked: closed vocabularies are `Literal`s, lists are
bounded, and an unknown key is a 422 (`extra="forbid"` from `ApiSchema`).
Which fields an employer must fill is the composer's decision, not the
storage format's.

**What a posting may not ask for.** No age, no date of birth and no gender,
in any form -- not a range, not a preference, not a "suitable for". Invariant 5
forbids age-gating outright (PRD section 3 rule 4), and a gender requirement
on a job is the same discrimination the questionnaire refuses to ask about.
`extra="forbid"` turns either into a 422, and a screening question that
asks about either is refused by its words. `test_a_job_cannot_ask_for_age_or_gender`
and `test_a_screening_question_cannot_ask_about_age_or_gender` hold both.

**Two audiences, two models.** `JobDetails` is the employer's. A candidate
reads `CandidateJobDetails`, which drops who the hiring manager is, the
screening questions, and the organisation's internal visibility settings.
The questions reach a candidate separately, as `CandidateScreening` (the
apply form), which never carries which answer knocks someone out. Building the candidate's view by
constructing the narrower model, rather than deleting keys from the wider one,
means a field added to `JobDetails` stays employer-only until somebody adds it
to the candidate's model on purpose.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
import unicodedata
import uuid
from collections.abc import Mapping
from typing import Annotated, Any, Literal

from pydantic import Field, model_validator

from app.core.links import is_shareable_link
from app.core.schemas import ApiSchema

Text = Annotated[str, Field(max_length=200)]
Line = Annotated[str, Field(min_length=1, max_length=500)]
Tag = Annotated[str, Field(min_length=1, max_length=80)]

#: Bullet lists (responsibilities, qualifications, benefits).
Lines = Annotated[list[Line], Field(max_length=30)]
#: Short labels (skills, tools, languages, certifications).
Tags = Annotated[list[Tag], Field(max_length=50)]

JobType = Literal["", "FULL_TIME", "PART_TIME", "BOTH", "CONTRACT", "INTERNSHIP", "FREELANCE"]
EmploymentType = Literal["", "PERMANENT", "TEMPORARY", "FIXED_TERM", "APPRENTICESHIP"]
SalaryPeriod = Literal["", "HOURLY", "DAILY", "MONTHLY", "ANNUAL"]
SalaryType = Literal[
    "", "FIXED", "FIXED_PLUS_VARIABLE", "PERFORMANCE_BASED", "INCENTIVE_ONLY", "STIPEND"
]
MinimumEducation = Literal[
    "",
    "NONE",
    "BELOW_10",
    "ITI",
    "CLASS_10",
    "CLASS_12",
    "DIPLOMA",
    "GRADUATE",
    "POST_GRADUATE",
    "DOCTORATE",
]
NoticePeriod = Literal["", "IMMEDIATE", "15_DAYS", "30_DAYS", "60_DAYS", "90_DAYS", "ANY"]
Relocation = Literal["", "REQUIRED", "PREFERRED", "NOT_REQUIRED"]
ApplicationMethod = Literal["BHARATPATH", "EXTERNAL"]
#: Stored by name, so a new control is a new member here and nowhere else in
#: the storage format. LONG_ANSWER added 2026-11-26 with apply-time answers.
QuestionType = Literal[
    "YES_NO", "SINGLE_CHOICE", "MULTIPLE_CHOICE", "SHORT_ANSWER", "LONG_ANSWER", "NUMERIC"
]
HiringTimeline = Literal[
    "", "WITHIN_1_WEEK", "WITHIN_2_WEEKS", "WITHIN_1_MONTH", "WITHIN_3_MONTHS", "FLEXIBLE"
]
Priority = Literal["NORMAL", "URGENT"]
Visibility = Literal["PUBLIC", "PRIVATE", "INVITE_ONLY"]
ApplicantAccess = Literal["ALL_MEMBERS", "HIRING_TEAM"]

#: Choice questions carry their options; the others must not.
CHOICE_TYPES = frozenset({"SINGLE_CHOICE", "MULTIPLE_CHOICE"})
YES_NO = ("Yes", "No")

_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")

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


def _asks_about_age_or_gender(text: str) -> bool:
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


class _Section(ApiSchema):
    """`ApiSchema` forbids unknown keys and strips control characters."""


class Basics(_Section):
    job_type: JobType = ""
    employment_type: EmploymentType = ""
    department: Text = ""
    category: Text = ""
    industry: Text = ""
    openings: Annotated[int | None, Field(default=None, ge=1, le=10_000)] = None


class Location(_Section):
    """The primary location and work mode are the `jobs` columns; these are
    the rest of where the work is."""

    additional_locations: Annotated[list[Tag], Field(max_length=20)] = Field(default_factory=list)
    relocation_assistance: bool = False


class Compensation(_Section):
    """The range itself is the mandatory `salary_*_minor` columns (PRD 5.2).

    **`disclosed` is how the listing draws the range, not whether it exists.**
    An undisclosed range is still entered, still stored, still what the board's
    salary filter compares against; a candidate's screen says "Not disclosed"
    instead of the numbers. Withholding the numbers from the candidate API
    entirely would be a change to PRD 5.2's transparency rule, which is the
    client's to make.
    """

    experience_max_months: Annotated[int | None, Field(default=None, ge=0, le=600)] = None
    period: SalaryPeriod = ""
    salary_type: SalaryType = ""
    disclosed: bool = True
    negotiable: bool = False


class Content(_Section):
    """The long-form description is the `jobs.description` column."""

    responsibilities: Lines = Field(default_factory=list)
    required_qualifications: Lines = Field(default_factory=list)
    preferred_qualifications: Lines = Field(default_factory=list)
    nice_to_have_skills: Tags = Field(default_factory=list)
    benefits: Lines = Field(default_factory=list)


class SkillExperience(_Section):
    skill: Tag
    years: Annotated[int, Field(ge=0, le=50)]


class Skills(_Section):
    """Required skills are the `jobs.skills` column, which search reads."""

    preferred: Tags = Field(default_factory=list)
    tools: Tags = Field(default_factory=list)
    primary: Annotated[str, Field(max_length=80)] = ""
    experience: Annotated[list[SkillExperience], Field(max_length=50)] = Field(default_factory=list)


class Education(_Section):
    minimum: MinimumEducation = ""
    ug_qualification: Text = ""
    ug_specialization: Text = ""
    pg_qualification: Text = ""
    pg_specialization: Text = ""
    certifications: Tags = Field(default_factory=list)


class Requirements(_Section):
    """What a role needs from the person doing it. Deliberately has no age
    and no gender field: see the module docstring."""

    languages: Annotated[list[Tag], Field(max_length=20)] = Field(default_factory=list)
    notice_period: NoticePeriod = ""
    shift: Literal["", "DAY", "EVENING", "NIGHT", "ROTATIONAL"] = ""
    travel: Literal["", "NONE", "OCCASIONAL", "FREQUENT", "FIELD_ROLE"] = ""
    work_authorization: Text = ""
    relocation: Relocation = ""


class CandidateApplication(_Section):
    """How to apply, as a candidate reads it. `external_url` and `email` are
    empty here unless the candidate may apply (`for_candidate`), so this model
    does not insist that an EXTERNAL method carries its link."""

    deadline: dt.date | None = None
    method: ApplicationMethod = "BHARATPATH"
    email: Annotated[str, Field(max_length=254)] = ""
    external_url: Annotated[str, Field(max_length=500)] = ""
    resume_required: bool = True
    cover_letter_required: bool = False
    portfolio_required: bool = False


class Application(CandidateApplication):
    @model_validator(mode="after")
    def _method(self) -> Application:
        if self.email and not _EMAIL.fullmatch(self.email):
            raise ValueError("application email is not an email address")
        if self.external_url and not self.external_url.startswith("https://"):
            # Every candidate who opens the job is shown this link. Only
            # https, so it cannot be `javascript:` or a downgrade.
            raise ValueError("external application URL must start with https://")
        if self.method == "EXTERNAL" and not self.external_url:
            raise ValueError("an external application needs its URL")
        return self


#: A question's handle: stable across edits, so an answer can be matched to
#: the question it answers after the employer reorders or rewords the list.
QuestionId = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")]


class ScreeningQuestion(_Section):
    """Recorded with the posting and asked at apply time (2026-11-26).

    **`id` is the server's.** A question sent without one is given a random
    id when the job is written (`with_new_question_ids`); one sent with an id
    keeps it, which is how an edit says "the same question". Documents written
    before ids existed read with positional ids (`parse_stored`). A knockout
    never refuses an application: whether the answer met it is recorded on
    the application for the employer to read."""

    id: QuestionId | None = None
    question: Annotated[str, Field(min_length=3, max_length=300)]
    type: QuestionType
    options: Annotated[list[Tag], Field(max_length=10)] = Field(default_factory=list)
    mandatory: bool = False
    knockout: bool = False
    #: The answers that pass a knockout question. Empty unless `knockout`.
    accepted_answers: Annotated[list[Tag], Field(max_length=10)] = Field(default_factory=list)

    @model_validator(mode="after")
    def _shape(self) -> ScreeningQuestion:
        if any(_asks_about_age_or_gender(t) for t in (self.question, *self.options)):
            # Invariant 5 and C3. A knockout makes it a gate; even without one,
            # the answer sits beside the application.
            raise ValueError("a screening question cannot ask about age or gender")
        if self.type in CHOICE_TYPES:
            if len(self.options) < 2:
                raise ValueError("a choice question needs at least two options")
            if len({o.casefold() for o in self.options}) != len(self.options):
                raise ValueError("a choice question's options must differ")
        elif self.options:
            raise ValueError(f"a {self.type} question has no options")
        if self.knockout:
            allowed = YES_NO if self.type == "YES_NO" else tuple(self.options)
            if self.type not in CHOICE_TYPES and self.type != "YES_NO":
                raise ValueError("only yes/no and choice questions can be knockout questions")
            if not self.accepted_answers:
                raise ValueError("a knockout question needs the answers that pass it")
            if any(a not in allowed for a in self.accepted_answers):
                raise ValueError("a knockout answer must be one of the question's options")
        elif self.accepted_answers:
            raise ValueError("accepted answers belong to knockout questions only")
        return self


class CandidateHiring(_Section):
    interview_rounds: Annotated[list[Tag], Field(max_length=10)] = Field(default_factory=list)
    timeline: HiringTimeline = ""
    priority: Priority = "NORMAL"
    expected_joining_date: dt.date | None = None


class Hiring(CandidateHiring):
    #: Who owns the hire inside the organisation. Employer-only.
    hiring_manager: Text = ""


class VisibilitySettings(_Section):
    """`visibility` is enforced: only PUBLIC jobs are listed on the candidate
    board. PRIVATE and INVITE_ONLY jobs are published but unlisted -- reached
    by a link the employer shares or through a shortlist invitation, never by
    search. The rest are recorded preferences: `featured` draws a badge,
    `allow_referrals` and `applicant_access` change no permission yet, and
    `publish_on` is a planned date -- publishing is still the employer's act,
    because it re-checks KYB and the subscription at that moment."""

    visibility: Visibility = "PUBLIC"
    featured: bool = False
    allow_referrals: bool = False
    applicant_access: ApplicantAccess = "ALL_MEMBERS"
    publish_on: dt.date | None = None


ClockTime = Annotated[str, Field(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
Address = Annotated[str, Field(max_length=500)]


class Posting(_Section):
    """Additional recruiter inputs. An absent posting preserves legacy jobs."""

    client_company: Text = ""
    schedule_start: ClockTime | None = None
    schedule_end: ClockTime | None = None
    flexible: bool = False
    working_days: int | None = Field(default=None, ge=1, le=7)
    weekly_off: Text = ""
    address: Address = ""
    unit: Text = ""
    landmark: Text = ""
    locality: Text = ""
    state: Text = ""
    pin: str = Field(default="", pattern=r"^(?:[1-9][0-9]{5})?$")
    latitude: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    longitude: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)
    address_public: bool = False
    territory: Text = ""
    office_days: int | None = Field(default=None, ge=1, le=7)
    radius_km: Literal[5, 10, 20, 50] | None = None
    accepts_relocation: bool | None = None
    incentive_min_minor: int | None = Field(default=None, ge=0, le=2147483647)
    incentive_max_minor: int | None = Field(default=None, ge=0, le=2147483647)
    incentive_basis: Text = ""
    candidate_fee: bool | None = None
    experience: Literal["RANGE", "ANY", "FRESHER", "EXPERIENCED"] = "RANGE"
    relevant_months: int | None = Field(default=None, ge=0, le=600)
    english: Literal["", "None required", "Basic", "Conversational", "Good", "Fluent"] = ""
    languages: list[Tag] = Field(default_factory=list, max_length=20)
    degrees: list[Text] = Field(default_factory=list, max_length=10)
    industries: list[Tag] = Field(default_factory=list, max_length=10)
    equipment: list[Tag] = Field(default_factory=list, max_length=20)
    supplied: list[Tag] = Field(default_factory=list, max_length=20)
    interviews: list[Literal["Walk-in", "In person", "Video", "Phone"]] = Field(
        default_factory=list, max_length=4
    )
    venue: Address = ""
    walk_dates: list[dt.date] = Field(default_factory=list, max_length=60)
    walk_start: ClockTime | None = None
    walk_end: ClockTime | None = None
    contact: Text = ""
    documents: list[Tag] = Field(default_factory=list, max_length=20)
    instructions: Address = ""
    registration: bool = False
    capacity: int | None = Field(default=None, ge=1, le=100000)
    formatted_description: bool = False

    def active_dates(self, today: dt.date, clock: str) -> list[dt.date]:
        if "Walk-in" not in self.interviews:
            return []
        return sorted(
            {
                day
                for day in self.walk_dates
                if day > today or (day == today and (self.walk_end or "23:59") > clock)
            }
        )

    def public_copy(self, *, shortlisted: bool, disclosed: bool) -> Posting:
        from app.core.pagination import IST

        now = dt.datetime.now(IST)
        result = self.model_copy(deep=True)
        if not (self.address_public or shortlisted):
            result.address = result.unit = result.landmark = result.pin = ""
            result.latitude = result.longitude = None
        if not disclosed:
            result.incentive_min_minor = result.incentive_max_minor = None
            result.incentive_basis = ""
        result.walk_dates = self.active_dates(now.date(), now.strftime("%H:%M"))
        if not result.walk_dates:
            result.interviews = [v for v in result.interviews if v != "Walk-in"]
            result.venue = result.contact = result.instructions = ""
            result.documents = []
            result.registration = False
            result.capacity = result.walk_start = result.walk_end = None
        return result


class JobDetails(_Section):
    posting: Posting | None = Field(default=None, exclude_if=lambda x: x is None)

    """Everything on a posting that is not a `jobs` column. Employer-facing."""

    basics: Basics = Field(default_factory=Basics)
    location: Location = Field(default_factory=Location)
    compensation: Compensation = Field(default_factory=Compensation)
    content: Content = Field(default_factory=Content)
    skills: Skills = Field(default_factory=Skills)
    education: Education = Field(default_factory=Education)
    requirements: Requirements = Field(default_factory=Requirements)
    application: Application = Field(default_factory=Application)
    screening_questions: Annotated[list[ScreeningQuestion], Field(max_length=10)] = Field(
        default_factory=list
    )
    hiring: Hiring = Field(default_factory=Hiring)
    settings: VisibilitySettings = Field(default_factory=VisibilitySettings)

    @model_validator(mode="after")
    def _distinct_question_ids(self) -> JobDetails:
        ids = [q.id for q in self.screening_questions if q.id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("two screening questions share an id")
        return self


class CandidateJobDetails(_Section):
    posting: Posting | None = Field(default=None, exclude_if=lambda x: x is None)
    """What a candidate reads. No hiring manager, no screening questions or
    knockout answers, no internal settings beyond the featured badge."""

    basics: Basics = Field(default_factory=Basics)
    location: Location = Field(default_factory=Location)
    compensation: Compensation = Field(default_factory=Compensation)
    content: Content = Field(default_factory=Content)
    skills: Skills = Field(default_factory=Skills)
    education: Education = Field(default_factory=Education)
    requirements: Requirements = Field(default_factory=Requirements)
    application: CandidateApplication = Field(default_factory=CandidateApplication)
    hiring: CandidateHiring = Field(default_factory=CandidateHiring)
    featured: bool = False


def parse_stored(raw: Any) -> JobDetails:
    """A stored document, as the employer's model. A row written before the
    column existed holds `{}`, which reads as every default.

    A question stored before ids existed reads as `legacy-<position>`:
    deterministic, so every read of the same row agrees, and written over
    with a random id the next time the employer saves the job."""
    details = JobDetails.model_validate(raw or {})
    for index, question in enumerate(details.screening_questions):
        if question.id is None:
            question.id = f"legacy-{index + 1}"
    return details


def with_new_question_ids(details: JobDetails) -> JobDetails:
    """Give every question sent without an id a fresh random one. Random,
    never positional: a positional id handed to a new question could be the
    id a removed question had, and an answer would then follow the id to a
    question it never answered."""
    for question in details.screening_questions:
        if question.id is None:
            question.id = uuid.uuid4().hex[:12]
    return details


class CandidateScreeningQuestion(_Section):
    """A question as the candidate is asked it: no knockout and no accepted
    answers, so nobody learns which answer the employer wants to hear."""

    id: str
    question: str
    type: QuestionType
    options: list[str] = Field(default_factory=list)
    mandatory: bool = False


class CandidateScreening(_Section):
    """What the apply form asks. `version` changes whenever anything the
    candidate sees changes; an application carries the version it answered,
    and a stale one is refused with `screening_questions_changed`."""

    version: str
    questions: list[CandidateScreeningQuestion] = Field(default_factory=list)


def candidate_questions(details: JobDetails) -> list[CandidateScreeningQuestion]:
    return [
        CandidateScreeningQuestion(
            id=str(q.id),
            question=q.question,
            type=q.type,
            options=list(YES_NO) if q.type == "YES_NO" else list(q.options),
            mandatory=q.mandatory,
        )
        for q in details.screening_questions
    ]


def screening_version(questions: list[CandidateScreeningQuestion]) -> str:
    """A hash of what the candidate is shown, in order. Knockout settings are
    not in it: changing which answer passes changes nothing on the form."""
    canonical = json.dumps(
        [q.model_dump(mode="json") for q in questions], sort_keys=True, ensure_ascii=False
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def candidate_screening(details: JobDetails) -> CandidateScreening:
    questions = candidate_questions(details)
    return CandidateScreening(version=screening_version(questions), questions=questions)


def for_candidate(
    details: JobDetails, *, may_apply: bool, shortlisted: bool = False
) -> CandidateJobDetails:
    """The candidate's view, built field by field from the narrower models.

    **The external link and the application email are routes around the apply
    endpoint**, so they are sent only when `may_apply`: the candidate meets the
    threshold and is visible to employers. Otherwise an EXTERNAL job would
    take applications from someone the score gate or a HIGH integrity signal
    refuses -- the same rule `apply` enforces with `is_candidate_visible`."""
    withheld: set[str] = set() if may_apply else {"external_url", "email"}
    return CandidateJobDetails(
        posting=details.posting.public_copy(
            shortlisted=shortlisted, disclosed=details.compensation.disclosed
        )
        if details.posting
        else None,
        basics=details.basics,
        location=details.location,
        compensation=details.compensation,
        content=details.content,
        skills=details.skills,
        education=details.education,
        requirements=details.requirements,
        application=CandidateApplication.model_validate(
            details.application.model_dump(
                include=set(CandidateApplication.model_fields) - withheld
            )
        ),
        hiring=CandidateHiring.model_validate(
            details.hiring.model_dump(include=set(CandidateHiring.model_fields))
        ),
        featured=details.settings.featured,
    )


def check_against_columns(
    details: JobDetails, *, skills: list[str], experience_min_months: int | None
) -> str | None:
    """The cross-checks between the document and the columns beside it. The
    error message, or None. Run on create and on the merged values of an edit,
    because an edit may change either side alone."""
    maximum = details.compensation.experience_max_months
    if (
        maximum is not None
        and experience_min_months is not None
        and maximum < experience_min_months
    ):
        return "maximum experience is below the minimum"
    primary = details.skills.primary
    if primary and primary.casefold() not in {s.casefold() for s in skills}:
        return "the primary skill must be one of the required skills"
    return None


#: What an edit has to write before its pay is judged.
_PAY = {"details", "salary_min_minor", "salary_max_minor"}


def _asks_about_the_person(question: ScreeningQuestion) -> bool:
    # One spelling of a letter that can be typed as one character or two.
    texts = [unicodedata.normalize("NFC", t) for t in (question.question, *question.options)]
    answers = [t.strip() for t in texts[1:]]
    groups = [t for t in answers if not _ANY_GROUP.fullmatch(t)]
    sentences = [texts[0], *(t for t in answers if not _GROUP_ANSWER.fullmatch(t))]
    return (
        any(_ABOUT_THE_PERSON.search(t) for t in sentences)
        or any(_PERSONAL_ANSWER.fullmatch(t) for t in answers)
        or (bool(groups) and all(_GROUP_ANSWER.fullmatch(t) for t in groups))
    )


def save_problem(
    details: JobDetails, written: Mapping[str, Any], *, low: int, high: int, draft: bool
) -> str | None:
    """Why an employer's save is refused, or None (2026-12-24).

    **Newer than some stored jobs, so not on the models above**: `parse_stored`
    reads every job back through those, and one written before a rule must
    still open. For the same reason an edit answers only for what it writes:
    `written` is what this request sends, while `details`, `low` and `high`
    are the job as it would be saved. An unfinished draft may leave out pay.
    """
    if "details" in written:
        for question in details.screening_questions:
            if _asks_about_the_person(question):
                return (
                    f'The question "{question.question}" cannot be used. A screening question '
                    "and its answers may not be about age, gender, marriage, pregnancy or "
                    "family. Change it or remove it."
                )
        link = details.application.external_url
        if link and not is_shareable_link(link):
            return (
                "Enter the full external application link, starting with https://. "
                "It cannot have spaces or a user name in it."
            )
    if (
        high == 0
        and not draft
        and written.keys() & _PAY
        and details.compensation.salary_type != "INCENTIVE_ONLY"
        # An unpaid internship is a real one, and could always be posted.
        and details.basics.job_type != "INTERNSHIP"
    ):
        return "Enter the salary, or choose Incentive only as the salary type."
    return None


def publication_problem(
    details: JobDetails, mode: str | None, low: int, high: int, now: dt.datetime
) -> str | None:
    p = details.posting
    if not p:
        return None
    if p.candidate_fee is not False:
        return "Confirm that candidates pay no fee or deposit."
    if bool(p.schedule_start) != bool(p.schedule_end) or (
        p.schedule_start and p.schedule_start == p.schedule_end
    ):
        return "Enter both shift times."
    if mode == "HYBRID" and (not p.office_days or p.office_days > (p.working_days or 7)):
        return "Check office days per week."
    if mode == "FIELD" and not p.territory.strip():
        return "Add a service territory."
    if (p.latitude is None) != (p.longitude is None):
        return "Confirm both map coordinates."
    pay = details.compensation.salary_type
    if pay == "INCENTIVE_ONLY" and (low or high or not p.incentive_basis.strip()):
        return "An incentive-only role needs a calculation basis and no fixed pay."
    if pay in ("FIXED_PLUS_VARIABLE", "INCENTIVE_ONLY") and (
        p.incentive_min_minor is None
        or not p.incentive_max_minor
        or p.incentive_min_minor > p.incentive_max_minor
    ):
        return "Enter a valid incentive range."
    if "Walk-in" in p.interviews:
        if (
            not p.venue.strip()
            or not p.active_dates(now.date(), now.strftime("%H:%M"))
            or not p.walk_start
            or not p.walk_end
            or p.walk_start >= p.walk_end
        ):
            return "Check the walk-in venue, dates and times."
        if (
            not p.address_public
            and p.address.strip()
            and p.address.strip().casefold() in p.venue.casefold()
        ):
            return "Make the office public to use it as a walk-in venue."
    return None
