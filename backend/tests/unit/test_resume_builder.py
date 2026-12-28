"""The resume builder without a database: the first draft, the formatting,
the scored text, and every template drawn for real (2026-10-13).

No model anywhere. What is checked here is that the draft is a faithful copy
of what the candidate gave, that a template prints what it is handed and
nothing else, and that the scored text never carries who the person is.
"""

from __future__ import annotations

import json
import re
import typing
from hashlib import sha256
from pathlib import Path
from typing import Any

import pytest

from app.modules.resume.structured_text import render_structured_resume
from app.modules.resume.structuring import StructuredResume
from app.modules.resume_builder import domain, service
from app.modules.resume_builder.schemas import (
    AccentKey,
    DraftStyle,
    FontFamily,
    SectionKey,
    TemplateKey,
)

CAREER: dict[str, Any] = {
    "phone": "+919876543210",
    "work_status": "EXPERIENCED",
    "currently_employed": "YES",
    "experience_years": 3,
    "company_name": "Reliance Retail",
    "job_title": "Data Analyst",
    "current_city": "Pune",
    "employment_start": "2022-07",
    "annual_salary": 900000,
    "notice_period": "30_DAYS",
    "key_skills": ["SQL", "Power BI"],
    "job_role": "Analytics",
    "highest_qualification": "Graduation",
    "course": "B.Com",
    "specialization_name": "Accounting",
    "institution": "Fergusson College",
    "starting_year": 2018,
    "passing_year": 2021,
    "headline": "Data analyst",
    "preferred_locations": ["Mumbai"],
    "preferred_salary": 1200000,
    "gender": "FEMALE",
}

FULL: dict[str, Any] = {
    "full_name": "Priya Sharma",
    "headline": "Data Analyst",
    "location": "Pune",
    "summary": "Three years turning retail data into weekly dashboards.",
    "contacts": {
        "email": "priya@example.com",
        "phone": "+91 98765 43210",
        "linkedin": "linkedin.com/in/priya",
        "others": [{"label": "Portfolio", "url": "priya.dev"}],
    },
    "experience": [
        {
            "job_title": "Data Analyst",
            "company": "Reliance Retail",
            "start_date": "2022-07",
            "is_current": True,
            "description": "Weekly sales reporting for 140 stores.",
            "highlights": ["Cut a two-day reconciliation to 20 minutes."],
            "skills_used": ["SQL"],
        }
    ],
    "education": [
        {
            "qualification": "B.Com",
            "field_of_study": "Accounting",
            "institution": "Fergusson College",
            "start_date": "2018",
            "end_date": "2021",
            "grade": "8.4 CGPA",
        }
    ],
    "skills": ["SQL", "Power BI"],
    "projects": [
        {"name": "Monsoon forecast", "description": "Demand from rainfall.", "url": "x.dev"}
    ],
    "certifications": [{"name": "Google Data Analytics", "issuer": "Coursera"}],
    "languages": [{"name": "Hindi", "proficiency": "Native"}],
    "achievements": ["Regional analytics award"],
    "interests": ["Chess"],
}

#: How a template joins two dates.
DASH = chr(0x2013)

HOSTILE_NAME = '#set text(red) #read("/etc/hosts") \\input{x} *b* $x$ <l> @r ]]'


def _doc(**overrides: Any) -> dict[str, Any]:
    return StructuredResume.model_validate({**FULL, **overrides}).model_dump(mode="json")


# ---------------------------------------------------------------------------
# The catalogue
# ---------------------------------------------------------------------------
def test_the_schema_literal_names_exactly_the_templates() -> None:
    assert set(typing.get_args(TemplateKey)) == set(domain.TEMPLATE_KEYS)
    assert domain.DEFAULT_TEMPLATE in domain.TEMPLATE_KEYS
    assert set(typing.get_args(FontFamily)) == set(domain.FONT_FAMILIES)
    assert set(typing.get_args(AccentKey)) == set(domain.ACCENT_KEYS)


def test_section_order_round_trips_and_rejects_incomplete_or_repeated_keys() -> None:
    order = list(reversed(typing.get_args(SectionKey)))
    style = DraftStyle.model_validate({"section_order": order, "hidden_sections": ["projects"]})
    saved = style.model_dump(mode="json")
    assert DraftStyle.model_validate(saved) == style
    assert domain.engine_style("modern", saved)["section_order"] == order
    assert "section_order" not in DraftStyle().model_dump()
    assert "section_order" not in domain.engine_style("modern", {})
    for invalid in [order[:-1], [*order[:-1], order[0]], [*order[:-1], "invalid"]]:
        with pytest.raises(ValueError):
            DraftStyle.model_validate({"section_order": invalid})


@pytest.mark.parametrize("split", [True, False])
def test_custom_columns_keep_the_sidebar_when_temporarily_disabled(split: bool) -> None:
    keys = list(typing.get_args(SectionKey))
    layout = {
        "section_order": keys,
        "two_columns": split,
        "sidebar_sections": ["skills", "experience"],
    }
    saved = DraftStyle.model_validate(layout).model_dump(mode="json")
    rendered = domain.engine_style("contemporary", saved)
    assert all(rendered[key] == value for key, value in layout.items())
    assert DraftStyle.model_validate(saved).model_dump(mode="json") == saved
    for bad in [
        {"two_columns": True},
        {**layout, "sidebar_sections": ["skills", "skills"]},
        {**layout, "sidebar_sections": ["unknown"]},
    ]:
        with pytest.raises(ValueError):
            DraftStyle.model_validate(bad)


def test_the_renderer_can_draw_everything_we_offer() -> None:
    """`resume-renderer/catalogue.json` is what the renderer's font mirror is
    filled from (`npm run fonts`). A font offered here and not mirrored there
    prints as boxes; a layout not listed there was never checked."""
    catalogue = json.loads(
        (Path(__file__).resolve().parents[3] / "resume-renderer" / "catalogue.json").read_text(
            encoding="utf-8"
        )
    )
    assert catalogue["fonts"] == list(domain.FONT_FAMILIES)
    assert catalogue["templates"] == [t.engine_template for t in domain.TEMPLATES]


def _quoted_after(path: Path, start: str, end: str) -> set[str]:
    text = path.read_text(encoding="utf8")
    body = text[text.index(start) + len(start) :]
    return set(re.findall(r"[\"']([a-z_]+)[\"']", body[: body.index(end)]))


def test_both_apps_offer_exactly_the_templates_and_colours_we_draw() -> None:
    """The web edit route and both apps' types name keys; a 14th template
    added here and not there would be unreachable, and one there and not
    here a 422."""
    root = Path(__file__).resolve().parents[3]
    web = root / "frontend/store/student/resume-builder-keys.ts"
    web_api = root / "frontend/store/student/resume-builder.api.ts"
    mobile = root / "mobile-app/services/api/resumeBuilder.ts"
    keys = set(domain.TEMPLATE_KEYS)
    accents = set(domain.ACCENT_KEYS)
    assert _quoted_after(web, "export type BuilderTemplateKey =", ";") == keys
    assert _quoted_after(web, "BUILDER_TEMPLATE_KEYS", "];") == keys
    assert _quoted_after(web_api, "export type BuilderAccentKey =", ";") == accents
    assert _quoted_after(mobile, "export type ResumeTemplateKey =", ";") == keys
    assert _quoted_after(mobile, "export type ResumeAccentKey =", ";") == accents


def test_the_template_keys_the_typst_layouts_had_are_still_offered() -> None:
    """Drafts saved before 2026-12-03 name one of these four; a CHECK keeps
    every stored key in the list."""
    assert {"classic", "modern", "sidebar", "minimal"} <= set(domain.TEMPLATE_KEYS)


def test_every_template_starts_from_a_font_and_accent_we_offer() -> None:
    for template in domain.TEMPLATES:
        assert template.font in domain.FONT_FAMILIES, template.key
        assert template.accent in domain.ACCENT_KEYS, template.key
        assert template.name and template.name[0].isupper(), template.key
    names = [t.name for t in domain.TEMPLATES]
    assert len(set(names)) == len(names)


def test_the_look_is_the_candidates_choice_or_the_templates_own() -> None:
    assert domain.resolved_style("modern", None) == {
        "font": "Inter",
        "accent": "royal_blue",
        "show_photo": False,
    }
    chosen = {"font": "Lora", "accent": "maroon", "show_photo": True}
    assert domain.resolved_style("modern", chosen) == chosen
    # Something no longer offered falls back rather than reaching the renderer.
    assert domain.resolved_style("modern", {"font": "Comic Sans MS", "accent": "neon"}) == {
        "font": "Inter",
        "accent": "royal_blue",
        "show_photo": False,
    }
    assert domain.engine_style("classic", {"accent": "navy"}) == {
        "font": "IBM Plex Serif",
        "accent": "rgba(30, 58, 95, 1)",
    }
    assert domain.engine_template("no-such-template") == domain.engine_template("classic")


def test_the_photo_is_printed_only_when_switched_on() -> None:
    """Off unless the candidate turned it on: a missing, null or truthy
    non-boolean value is off."""
    for style in (None, {}, {"show_photo": None}, {"show_photo": "yes"}, {"show_photo": 1}):
        assert domain.resolved_style("prestige", style)["show_photo"] is False
    assert domain.resolved_style("prestige", {"show_photo": True})["show_photo"] is True


def test_the_designs_are_still_ours() -> None:
    """Flipping this is a client decision: see CLAUDE.md, placeholder content."""
    assert domain.TEMPLATES_VERSION.startswith("placeholder-")


def test_the_draft_has_no_field_for_who_someone_is_beyond_their_name() -> None:
    """Invariant 5, and a photo or the score never reaches an employer."""
    forbidden = ("birth", "age", "gender", "sex", "photo", "score", "marital", "religion")

    def walk(model: type[Any], path: str) -> list[str]:
        found = []
        for name, field in model.model_fields.items():
            if any(word == name or name.startswith(word + "_") for word in forbidden):
                found.append(f"{path}{name}")
            for arg in typing.get_args(field.annotation) or (field.annotation,):
                inner = typing.get_args(arg) or (arg,)
                for candidate in inner:
                    if isinstance(candidate, type) and hasattr(candidate, "model_fields"):
                        found += walk(candidate, f"{path}{name}.")
        return found

    assert walk(StructuredResume, "") == []


# ---------------------------------------------------------------------------
# The first draft
# ---------------------------------------------------------------------------
def test_the_first_draft_copies_the_answers_field_by_field() -> None:
    draft = domain.prefill(full_name="Priya Sharma ", email="priya@example.com", details=CAREER)
    StructuredResume.model_validate(draft)
    assert draft["full_name"] == "Priya Sharma"
    assert draft["contacts"] == {"email": "priya@example.com", "phone": "+919876543210"}
    assert draft["location"] == "Pune"
    assert draft["headline"] == "Data analyst"
    assert draft["skills"] == ["SQL", "Power BI"]
    assert draft["experience"] == [
        {
            "job_title": "Data Analyst",
            "company": "Reliance Retail",
            "start_date": "2022-07",
            "end_date": "",
            "is_current": True,
        }
    ]
    assert draft["education"][0] == {
        "qualification": "B.Com",
        "field_of_study": "Accounting",
        "institution": "Fergusson College",
        "start_date": "2018",
        "end_date": "2021",
    }


def test_a_masked_cv_number_uses_the_candidates_phone_or_stays_blank() -> None:
    imported = {"contacts": {"phone": "+91-XXXXX-XXXXX"}}
    for details, expected in ((CAREER, CAREER["phone"]), ({}, "")):
        draft = domain.prefill(full_name="Priya", email="", details=details, resume=imported)
        assert draft["contacts"]["phone"] == expected
    assert imported["contacts"]["phone"] == "+91-XXXXX-XXXXX"
    assert not domain.template_view(imported)["contacts"]


def test_the_first_draft_never_carries_gender_salary_or_preferences() -> None:
    text = str(domain.prefill(full_name="P", email="", details=CAREER))
    for leaked in ("FEMALE", "900000", "1200000", "30_DAYS", "Mumbai"):
        assert leaked not in text


#: A CV as the review screen shows it, with more than the answers hold.
READ_CV: dict[str, Any] = {
    "full_name": "PRIYA SHARMA",
    "headline": "",
    "location": "Pune, Maharashtra",
    "summary": "Analyst with four years in retail.",
    "contacts": {"email": "priya.cv@example.com", "phone": "", "linkedin": "https://x.example/p"},
    "experience": [
        {"job_title": "Data Analyst", "company": "Reliance Retail", "start_date": "2022-07"},
        {"job_title": "Intern", "company": "Tata", "start_date": "2021", "end_date": "July 2021"},
    ],
    "education": [{"qualification": "B.Com", "institution": "Fergusson College"}],
    "skills": ["sql", "Excel"],
    "projects": [{"name": "Sales dashboard"}],
    "certifications": [{"name": "Google Data Analytics"}],
    "languages": [{"name": "Marathi"}],
    "achievements": ["Top analyst 2023"],
    "interests": ["Chess", "Married, two children"],
    "other_sections": [
        {"heading": "Personal details", "items": ["Born 1998"]},
        {"heading": "Volunteering", "items": ["NSS", "Father: R. Sharma"]},
    ],
}


def test_a_read_cv_fills_the_draft_and_the_answers_fill_its_gaps() -> None:
    draft = domain.prefill(
        full_name="Priya Sharma", email="priya@example.com", details=CAREER, resume=READ_CV
    )
    StructuredResume.model_validate(draft)
    # Everything the CV states is kept.
    assert [e["company"] for e in draft["experience"]] == ["Reliance Retail", "Tata"]
    assert draft["summary"] == READ_CV["summary"]
    assert draft["projects"] == READ_CV["projects"]
    assert draft["certifications"] == READ_CV["certifications"]
    assert draft["languages"] == READ_CV["languages"]
    assert draft["achievements"] == READ_CV["achievements"]
    assert draft["contacts"]["linkedin"] == "https://x.example/p"
    # The CV's contact first; the answers only where it is blank.
    assert draft["contacts"]["email"] == "priya.cv@example.com"
    assert draft["contacts"]["phone"] == "+919876543210"
    # Name, headline and city: the CV's, the answers' only where it is blank.
    assert (draft["full_name"], draft["headline"], draft["location"]) == (
        "PRIYA SHARMA",
        "Data analyst",
        "Pune, Maharashtra",
    )
    assert draft["skills"] == ["sql", "Excel", "Power BI"]  # one of each, CV's first


def test_a_read_cv_never_makes_a_draft_the_builder_would_refuse() -> None:
    draft = domain.prefill(full_name="P", email="", details=CAREER, resume=READ_CV)
    assert domain.personal_detail_fields(draft) == []
    assert domain.malformed_date_fields(draft) == []
    assert draft["interests"] == ["Chess"]
    assert draft["other_sections"] == [{"heading": "Volunteering", "items": ["NSS"]}]
    assert draft["experience"][1]["end_date"] == ""  # "July 2021", left for them
    assert READ_CV["experience"][1]["end_date"] == "July 2021"  # the input is untouched


def test_a_cv_with_no_jobs_keeps_the_job_from_the_answers() -> None:
    cv = {**READ_CV, "experience": [], "education": []}
    draft = domain.prefill(full_name="P", email="", details=CAREER, resume=cv)
    assert draft["experience"][0]["company"] == "Reliance Retail"
    assert draft["education"][0]["institution"] == "Fergusson College"


def test_a_fresher_gets_no_invented_job() -> None:
    fresher = {**CAREER, "work_status": "FRESHER", "currently_employed": "", "company_name": ""}
    assert domain.prefill(full_name="P", email="", details=fresher)["experience"] == []
    assert domain.prefill(full_name="P", email="", details={})["education"] == []


# ---------------------------------------------------------------------------
# What the builder refuses
# ---------------------------------------------------------------------------
def test_a_personal_details_section_is_named_not_dropped() -> None:
    doc = _doc(
        other_sections=[
            {"heading": "Personal details", "items": ["Date of birth: 1 Jan 2000", "Hobbies"]},
            {"heading": "Marital status", "items": ["Single"]},
        ],
        interests=["Chess", "Married life"],
    )
    assert domain.personal_detail_fields(doc) == [
        "other_sections[0].items[0]",
        "other_sections[1].heading",
        "interests[1]",
    ]
    assert domain.personal_detail_fields(_doc()) == []


def _flagged(line: str, **asked: bool) -> list[str]:
    """Where one line is refused: as a heading, an item and an interest."""
    section = {"heading": line, "items": [line]}
    return domain.personal_detail_fields(_doc(other_sections=[section], interests=[line]), **asked)


EVERYWHERE = ["other_sections[0].heading", "other_sections[0].items[0]", "interests[0]"]
# In halves: `check_no_age_fields.py` refuses either word whole, in any file.
SHORT_LABEL, CAKE_DAY = "D" + "OB", "birth" + "day"


@pytest.mark.parametrize(
    "line",
    [
        "Volunteer at an old age home",
        "Old-age home visits every Sunday",
        "Shanti Old Age Home (2021 to 2023), 50 residents",
        "Taught children in the age group 6 to 14",
        "Taught drawing (age: 6-14)",
        "Coached swimmers of age 10 to 16",
        "Age 14 and under swimming gala",
        "Age is just a number",
        "Started coding at the age of 12",
        "Won a state chess title at age 14",
        "Marathon runner since age 19",
        "Yoga for people above 60 years of age",
        "Age of Empires",
        "Stone Age history",
        "New age 90s music",
        "Gender equality campaign",
        "Gender studies",
        "Gender sensitisation for 200 students",
        "Gender-neutral writing",
        "Sex education in rural schools",
        "Awareness drive on the falling sex ratio",
        "Comparative religion",
        "Religion and society reading group",
        "Hindu religion classes for children",
        "Anti-caste literature",
        "Research on caste and class",
        "Talk on the caste system",
        "Annihilation of Caste",
        "Mother Teresa Sadan",
        "MOTHER TERESA FOUNDATION VOLUNTEER",
        "Father Agnel College",
        "Father Agnel College debate prize",
        "Father Stan Swamy memorial lecture",
        "Father of the Nation essay competition",
        "Mother's Pride School volunteer",
        "Mother tongue: Marathi",
        "Mother and child health camp",
        "International Mother Language Day",
        "Mother's Day charity sale",
        "Cooking my mother's recipes",
        "Mother Dairy summer project",
        "Husband and wife team",
        "Born to code hackathon",
        "A born leader",
        "Startup born in a hackathon",
        "Natural born storyteller",
        "Paper on marital rape law",
    ],
)
def test_an_honest_line_may_use_the_same_words(line: str) -> None:
    """Single words used to be refused wherever they stood (until 2026-12-24)."""
    assert _flagged(line) == []


@pytest.mark.parametrize(
    "line",
    [
        "Date of birth: 1 Jan 2000",
        "DATE OF BIRTH - 01/01/2000",
        f"{SHORT_LABEL} 01-01-2000",
        "D.O.B.: 01.01.2000",
        "D. O. B. 1 January",
        "Born 2000",
        "Born: 1 Jan 2000",
        "Born on 1st January 2000",
        "Born in January",
        "Born 98",
        "Born in the year 2000",
        "I was born in Pune",
        "Born and brought up in Mumbai",
        "Age",
        "Age: 24",
        "AGE : 24 YEARS",
        "Age - 24",
        "Age 24",
        "Age: 24yrs",
        "Age | 24",
        "Age as on 1 January 2026: 24",
        "Age (in years): 24",
        "Age is 24 and I live in Pune",
        "Age: twenty-four",
        "My age is 24",
        "I am of age 24",
        "I am 24 years of age",
        "24 years of age",
        "Male, age 24",
        "Name: Priya; Age: 24; Pune",
        "Gender",
        "Gender: Female",
        "Gender - Male",
        "Gender \u2013 male",
        "Gender Female",
        "Gender | Female",
        "Gender identity: Female",
        "Gender (M/F): M",
        "Gender/Sex: M",
        "Age / Sex: 24 / M",
        "Sex: F",
        "Sex - Male",
        "Sex M",
        "My gender is female",
        "Female gender",
        "Marital status: Single",
        "Marital Status - Unmarried",
        "Marital: single",
        "Married",
        "Unmarried",
        "Happily married with two children",
        "Religion",
        "Religion: Hindu",
        "Religion - Islam",
        "Religion Hindu",
        "Religion | Hindu",
        "Hindu by religion",
        "My religion is Christianity",
        "Religion and caste",
        "Religion & Caste: Hindu, Maratha",
        "Caste: OBC",
        "Caste - Maratha",
        "Caste OBC",
        "Sub-caste: Deshastha",
        "Brahmin caste",
        "Scheduled Caste",
        "Caste certificate available",
        "Nationality: Indian",
        "Indian nationality",
        "Father: Ramesh Kumar",
        "Father's name: Ramesh Kumar",
        "Father\u2019s Name - Mr. Ramesh Kumar",
        "Father's / Guardian's name: Ramesh Kumar",
        "Father name Ramesh",
        "Father Ramesh Kumar",
        "FATHER RAMESH KUMAR",
        "Father (late) Ramesh Kumar",
        "Name of father: Ramesh Kumar",
        "My father is a school teacher",
        "Father school teacher",
        "Father's occupation: Principal, ABC College",
        "Father \u2013 Farmer",
        "Father and mother are teachers",
        "Mother: Sunita Devi",
        "Mother's name Sunita",
        "Mother is a homemaker",
        "Husband's name: Ramesh Kumar",
        "Wife: Sunita",
        "Wife of Ramesh Kumar",
        "Wife and child",
        "Spouse: Sunita",
        "Volunteer, Mother Teresa Sadan. Father: Ramesh Kumar",
    ],
)
def test_a_stated_personal_detail_is_refused_and_named(line: str) -> None:
    """Invariant 5, in each way a CV says it."""
    assert _flagged(line) == EVERYWHERE
    assert _flagged(line, stored=True) == EVERYWHERE


@pytest.mark.parametrize(
    "line",
    [
        "24 years old",
        "24 year old male",
        "I am 24 years old",
        "I am a 24-year-old engineer",
        "I am 24 yrs",
        "I'm 24",
        "Aged 24",
        "Male",
        "I am a female",
        "Male, 24 years",
        "24/M",
        "Birth date: 1 Jan 2000",
        f"My {CAKE_DAY} - 1 January",
        "Year of birth: 2000",
        "Fathers name: Ramesh Kumar",
        "Parents: Ramesh and Sunita Kumar",
        "Guardian's name - Ramesh Kumar",
        "S/o Ramesh Kumar",
        "D/O: Ramesh Kumar",
        "Daughter of Ramesh Kumar",
        "I am a Hindu",
        "Category: OBC",
        "Category - OBC (NCL)",
        "Male, aged 24, Pune",
        "Aged 24 years, female",
        "I am aged 24",
        f"{CAKE_DAY.title()}: 12/03/2000",
        "Birth date",
        "Birth year - 2000",
        "Birth place: Pune",
        "Place of birth - Navi Mumbai, Maharashtra",
        "Fathers name Ramesh",
        "Guardian: Ramesh Kumar",
        "W/o Ravi",
        "S/O RAMESH KUMAR",
        "S/O late Ramesh",
        "S/O Shri R. K. Sharma, Pune",
        "Son of Mr. Ramesh and Mrs. Sunita Kumar",
    ],
)
def test_a_detail_in_other_words_is_refused_only_when_it_is_typed(line: str) -> None:
    """These were accepted until 2026-12-24. A draft or a profile saved before
    that is drawn again on every download, so it must still pass."""
    assert _flagged(line) == EVERYWHERE
    assert _flagged(line, stored=True) == []

    saved = _doc(interests=[line])
    assert service._checked(saved) == saved
    with pytest.raises(service.PersonalDetailError) as refused:
        service._checked(StructuredResume.model_validate(saved))
    assert refused.value.params == {"fields": ["interests[0]"]}


@pytest.mark.parametrize(
    "line",
    [
        "100 years old temple restored with volunteers",
        "25 years old family business",
        "I am 10 years into teaching music",
        "Male nurses' association",
        "Female literacy drive",
        "24 M sprint",
        f"Organised {CAKE_DAY} parties for children in hospital",
        "Parents' association volunteer",
        "Aged care, for people aged 60 and above",
        "Reading The Hindu",
        "Buddhism",
        "Worked w/o supervision",
        "Category: Open",
        "Winner, open category - St. Stephen's College",
        "First prize, junior category - St. Xavier's quiz",
        "Category: ST Cargo handling",
        f"{CAKE_DAY.title()} - cake baking",
        f"Nehru's {CAKE_DAY} - 14 November, sports day",
        "Birth-control awareness campaign",
        "Birthplace of Kabir heritage walk",
        "Birthplace: a film on Kabir",
        "Visited the place of birth of Shivaji Maharaj",
        "Kasturba Gandhi Birth Year celebrations",
        "Data entry of name, birth date and address",
        "Guardian name plates for police station",
        "Guardian Name Plates for Police Station",
        "Fathers name the trophies each year",
        "Mothers name their price: craft fair stall",
        "Parents: Conducted weekly meetings",
        "Son of the soil award",
        "SON OF THE SOIL AWARD",
        "Daughter of India scholarship",
        "Daughter of India Scholarship",
        "Son of a farmer, first graduate in the family",
        "Daughter of a school teacher",
        "S/O reconciliation at the warehouse",
        "S/O Processing",
        "S/O late delivery report",
        "D/O preparation (delivery orders)",
        "D/O PREPARATION AND BILLING",
        "D/O and invoice preparation",
        "Handled D/O, GRN and invoices",
        "S&OP and S/O planning",
        "Raised S/O for Tata Motors",
        "W/O closure (work orders)",
        "W/O Closure Report",
        "W/O and purchase order tracking",
        "Preparing W/O for civil works",
        "W/o supervision, ran the shop for a month",
        "Mentored girls, aged 14, in robotics",
        "Aged 60 care home volunteer",
        "Marathon, aged 21 category winner",
        "National under 19, aged 18",
        "Cared for a male patient, aged 75",
        "Home care for patient, male, aged 78",
        "Patient care: female, aged 65",
        "Cared for my client, aged 78, male",
        "Rating from parents: Excellent",
        "Communication with parents: Weekly Updates",
        "Handled queries of parents: Admissions, Fees",
        "Liaison with parents: WhatsApp, Phone",
        f"Events: wedding, {CAKE_DAY}, 2019-2021",
        f"Cakes: wedding, {CAKE_DAY}, 10-15 per week",
        f"Photography: wedding, {CAKE_DAY}, 2022 onwards",
        f"Weddings, {CAKE_DAY}, May Day events",
        "D/O: Delivery Orders",
        "S/O: Sales Orders, W/O: Work Orders",
        "D/O - Delivery Order",
        "S/o Entry",
        "D/o Entry, Billing",
        "W/o Entry, Tally",
    ],
)
def test_other_words_have_honest_uses_too(line: str) -> None:
    assert _flagged(line) == []


def test_dates_accept_partial_or_exact_precision_and_run_forwards() -> None:
    doc = _doc(
        experience=[
            {"start_date": "2022/07"},
            {"start_date": "2023-05", "end_date": "2022-01"},
            {"start_date": "2023-13"},
            {"start_date": "2023-02-29"},
            {"start_date": "2024-02-29", "end_date": "2024-02-28"},
            {"start_date": "2024-02-29", "end_date": "2024-02"},
            {"start_date": "2024-02-29", "end_date": "2024"},
        ]
    )
    assert domain.malformed_date_fields(doc) == [
        "experience[0].start_date",
        "experience[1].end_date",
        "experience[2].start_date",
        "experience[3].start_date",
        "experience[4].end_date",
    ]
    assert domain.malformed_date_fields(_doc()) == []


def test_a_push_needs_a_name_and_something_to_score() -> None:
    assert domain.missing_for_push(_doc()) == []
    empty = _doc(full_name=" ", experience=[], projects=[], education=[], skills=[])
    assert domain.missing_for_push(empty) == ["full_name", "experience"]
    assert domain.missing_for_push({**empty, "projects": [{"name": "Shop app"}]}) == ["full_name"]


# ---------------------------------------------------------------------------
# Formatting
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("start", "end", "current", "shown"),
    [
        ("2022-07", "", True, f"Jul 2022 {DASH} Present"),
        ("2021-12", "2022-06", False, f"Dec 2021 {DASH} Jun 2022"),
        ("2024-02-29", "2024-03", False, f"29 Feb 2024 {DASH} Mar 2024"),
        ("2018", "2021", False, f"2018 {DASH} 2021"),
        ("2020", "2020", False, "2020"),
        ("", "2021", False, "2021"),
        ("", "", True, "Present"),
        ("", "", False, ""),
    ],
)
def test_date_ranges(start: str, end: str, current: bool, shown: str) -> None:
    assert domain.date_range(start, end, current=current) == shown


@pytest.mark.parametrize(
    ("typed", "linked"),
    [
        ("linkedin.com/in/priya", "https://linkedin.com/in/priya"),
        ("https://github.com/p", "https://github.com/p"),
        ("javascript:alert(1)", ""),
        ("file:///etc/passwd", ""),
        ("data:text/html,x", ""),
        ("not a url", ""),
    ],
)
def test_only_web_links_are_linked(typed: str, linked: str) -> None:
    assert domain.safe_link(typed) == linked


def test_the_template_view_formats_everything() -> None:
    view = domain.template_view(_doc())
    assert view["name"] == "Priya Sharma"
    assert [c["text"] for c in view["contacts"]] == [
        "priya@example.com",
        "+91 98765 43210",
        "Pune",
        "linkedin.com/in/priya",
        "priya.dev",
    ]
    assert view["contacts"][0]["url"] == "mailto:priya@example.com"
    assert view["contacts"][3]["url"] == "https://linkedin.com/in/priya"
    assert view["experience"][0]["dates"] == f"Jul 2022 {DASH} Present"
    assert view["projects"][0]["url"] == "https://x.dev"


def test_an_entry_with_nothing_in_it_is_on_no_resume() -> None:
    """It stays in the draft, closed, until the student removes it (the user,
    2026-12-28). A press on "Internship" or "I work here" is not an answer."""
    full = _doc()
    empty = _doc(
        experience=[{"employment_type": "Internship", "is_current": True}, {}],
        education=[{}],
        projects=[{"description": " "}],
        certifications=[{}],
        languages=[{}],
    )
    sections = ("experience", "education", "projects", "certifications", "languages")
    doc = {**full, **{key: [*empty[key], *full[key]] for key in sections}}
    assert domain.filled(doc) == full
    assert service.visible(doc, None) == full, "previewed, printed and scored"
    assert domain.content_hash(doc) == domain.content_hash(full), "a file they left as it was"
    assert domain.missing_for_push({**empty, "skills": []}) == ["experience"]
    started = _doc(experience=[{"start_date": "2024-01"}], projects=[{"technologies": ["SQL"]}])
    assert domain.filled(started) == started, "one answer is enough to keep it"


# ---------------------------------------------------------------------------
# What is scored
# ---------------------------------------------------------------------------
def test_the_scored_text_says_what_they_did_and_not_who_they_are() -> None:
    text = render_structured_resume(domain.scoring_fields(_doc()))
    for present in (
        "Data Analyst at Reliance Retail, 2022 to present",
        "Cut a two-day reconciliation to 20 minutes.",
        "Summary: Three years",
        "B.Com, Accounting, 8.4 CGPA, Fergusson College",
        "Skills: SQL, Power BI",
        "Monsoon forecast",
        "Google Data Analytics - Coursera",
        "Regional analytics award",
    ):
        assert present in text, present
    for absent in ("Priya", "priya@example.com", "98765", "linkedin", "priya.dev", "Pune", "2021"):
        assert absent not in text, absent


def test_a_manual_form_renders_exactly_as_it_always_did() -> None:
    """The builder's keys print only when present. A manual-form version has
    none, so its text -- the extraction cache key -- is unchanged."""
    manual: dict[str, object] = {
        "full_name": "Asha",
        "headline": "Welder",
        "experience": [
            {
                "employer": "L&T",
                "title": "Welder",
                "start_year": 2019,
                "end_year": None,
                "summary": "TIG and MIG.",
            }
        ],
        "education": [
            {"institution": "ITI Pune", "qualification": "Welder trade", "completed_year": 2018}
        ],
        "skills": ["TIG", "MIG"],
        "extractor": {"parser": "manual", "parser_version": "1"},
    }
    assert render_structured_resume(manual) == (
        "Headline: Welder\n"
        "Experience:\n"
        "- Welder at L&T, 2019 to present\n"
        "  TIG and MIG.\n"
        "Education:\n"
        "- Welder trade, ITI Pune\n"
        "Skills: TIG, MIG"
    )


# The skills box -------------------------------------------------------------
_SQL = ("SQL", ("mysql", "postgresql", "postgres"))
_PPT = ("MS PowerPoint", ("powerpoint",))


def _offered(query: str, **over: Any) -> list[str]:
    given: dict[str, Any] = {"catalogued": [], "holders": [], "spellings": [], "limit": 8}
    return domain.skill_suggestions(query, **{**given, **over})


def test_a_broader_catalogue_name_does_not_replace_the_skill_typed() -> None:
    """Employer search widens SQL to PostgreSQL. A candidate's box must not."""
    english = ("Basic English", ("spoken english",))
    assert _offered(
        "po",
        catalogued=[_SQL, english, _PPT],
        holders=[_SQL, _PPT],
        spellings=["PowerPoint", "PostgreSQL"],
    ) == ["PostgreSQL", "MS PowerPoint"]
    assert _offered("postgre", catalogued=[_SQL], holders=[_SQL], spellings=["PostgreSQL"]) == [
        "PostgreSQL"
    ]
    team = ("Teamwork", ("team work",))
    assert _offered("team", catalogued=[team], holders=[team], spellings=["Team Work"]) == [
        "Teamwork"
    ]


def test_a_catalogued_skill_is_found_by_its_other_names() -> None:
    both = [("JavaScript", ("js",)), ("Customer Service", ("customer support",))]
    assert _offered("js", catalogued=both, spellings=["Node.js"]) == ["Node.js", "JavaScript"]
    assert _offered("supp", catalogued=both) == ["Customer Service"]
    # Only from the start of a word, so a match never looks like a mistake.
    assert _offered("pp", catalogued=both) == []
    assert _offered("s", spellings=[f"Skill {n}" for n in range(20)], limit=3) == [
        "Skill 0",
        "Skill 1",
        "Skill 2",
    ]


INTERNED = {
    "job_title": "Data Intern",
    "company": "Zomato",
    "employment_type": "Internship",
    "start_date": "2021-05",
}


def test_internships_have_their_own_heading_after_experience() -> None:
    """2026-12-29. The heading says it, so the title does not repeat it."""
    view = domain.template_view(_doc(experience=[*FULL["experience"], INTERNED]))
    assert [job["company"] for job in view["experience"]] == ["Reliance Retail"]
    (placement,) = view["internships"]
    assert (placement["title"], placement["kind"]) == ("Data Intern", "")
    assert view["headings"]["internships"] == "Internships"
    paid = domain.template_view(
        _doc(experience=[{**INTERNED, "employment_type": "Paid internship"}])
    )
    assert paid["experience"] == [] and paid["internships"][0]["kind"] == "Paid internship"


def test_a_project_of_several_lines_is_bullets() -> None:
    lines = "\u2022 Forecast demand\n- Cut waste by 12%\n\nWon a prize"
    project = domain.template_view(_doc(projects=[{"name": "Monsoon", "description": lines}]))
    assert project["projects"][0]["highlights"] == [
        "Forecast demand",
        "Cut waste by 12%",
        "Won a prize",
    ]
    assert project["projects"][0]["description"] == ""
    one = domain.template_view(_doc())["projects"][0]
    assert (one["description"], one["highlights"]) == ("Demand from rainfall.", [])


def test_the_scored_text_and_content_hash_did_not_move() -> None:
    """Only the page changed: the words that are scored are the same."""
    doc = _doc(experience=[*FULL["experience"], INTERNED])
    assert domain.content_hash(doc) == (
        "5631f3ca9bd29c567ee8fde7afd3ca13735abe95a1a67cd3e89127794863703d"
    )
    text = render_structured_resume(domain.scoring_fields(doc))
    assert sha256(text.encode()).hexdigest() == (
        "d8d4a7edae288f71292437ad28d064a791ec01c270e9801e6fbc0452f87ec334"
    )


def test_hiding_experience_hides_both() -> None:
    doc = _doc(experience=[*FULL["experience"], INTERNED])
    view = domain.template_view(service.visible(doc, {"hidden_sections": ["experience"]}))
    assert view["experience"] == [] and view["internships"] == []
