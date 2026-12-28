"""resume_builder - Pydantic request/response DTOs

The draft's content is `resume.structuring.StructuredResume`: the same
document both apps already show on the resume review screen, so the editor,
the thirteen templates and an employer's view of the resume share one shape.
**It has no field for date of birth, age, gender, a photo or the score, and
must never get one** (invariant 5). The photo is not content: it is the
candidate's own profile photo, printed on the PDF only when `style.show_photo`
is on (2026-12-03), and never sent anywhere as a field.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal, get_args

from pydantic import Field, field_validator, model_validator

from app.core.schemas import ApiSchema
from app.modules.resume.points import ResumePoint
from app.modules.resume.structuring import StructuredResume

#: Held equal to `domain.TEMPLATE_KEYS`, `domain.FONT_FAMILIES` and
#: `domain.ACCENT_KEYS` by a test. Literals so the OpenAPI document lists the
#: choices.
TemplateKey = Literal[
    "classic",
    "modern",
    "minimal",
    "sidebar",
    "executive",
    "corporate",
    "professional",
    "elegant",
    "structured",
    "timeline",
    "prestige",
    "spotlight",
    "contemporary",
]
FontFamily = Literal[
    "Inter",
    "Lato",
    "Roboto",
    "Open Sans",
    "Source Sans 3",
    "IBM Plex Sans",
    "Montserrat",
    "Nunito Sans",
    "Merriweather",
    "Libre Baskerville",
    "EB Garamond",
    "Source Serif 4",
    "IBM Plex Serif",
    "Lora",
]
AccentKey = Literal["navy", "royal_blue", "teal", "forest", "maroon", "indigo", "charcoal", "black"]


class TemplateInfo(ApiSchema):
    key: TemplateKey
    name: str
    description: str
    columns: int
    #: Whether the layout has a place for a photo (2026-12-03).
    supports_photo: bool = False
    #: The font and accent the template starts with.
    font: FontFamily
    accent: AccentKey


class FontInfo(ApiSchema):
    family: FontFamily
    category: Literal["sans", "serif"]


class AccentInfo(ApiSchema):
    key: AccentKey
    name: str
    #: `#rrggbb`, for a swatch.
    hex: str


class SkillNames(ApiSchema):
    """Suggestions for the skills box. Anything else typed is still a skill."""

    items: list[str]


class TemplatesResponse(ApiSchema):
    templates: list[TemplateInfo]
    default: TemplateKey
    #: Changes whenever any layout does.
    version: str
    fonts: list[FontInfo] = Field(default_factory=list)
    accents: list[AccentInfo] = Field(default_factory=list)


SectionKey = Literal[
    "summary",
    "experience",
    "education",
    "skills",
    "projects",
    "certifications",
    "languages",
    "achievements",
    "interests",
    "other_sections",
]


class DraftStyle(ApiSchema):
    """How the resume looks (2026-12-03). `null` font or accent means the
    template's own. **`show_photo` prints the candidate's profile photo**,
    and only on a template that `supports_photo`; it is off until they turn
    it on, and the photo itself is the one on their profile -- nothing is
    uploaded here."""

    font: FontFamily | None = None
    accent: AccentKey | None = None
    show_photo: bool = False
    hidden_sections: list[SectionKey] = Field(
        default_factory=list, max_length=10, exclude_if=lambda v: not v
    )
    section_order: list[SectionKey] = Field(
        default_factory=list, max_length=10, exclude_if=lambda v: not v
    )

    two_columns: bool | None = Field(default=None, exclude_if=lambda v: v is None)
    sidebar_sections: list[SectionKey] | None = Field(
        default=None, max_length=10, exclude_if=lambda v: v is None
    )

    @model_validator(mode="after")
    def valid_columns(self) -> DraftStyle:
        if self.two_columns is not None or self.sidebar_sections is not None:
            if not self.section_order or self.two_columns is None or self.sidebar_sections is None:
                raise ValueError("Custom columns require an order and sidebar assignment.")
            if len(set(self.sidebar_sections)) != len(self.sidebar_sections):
                raise ValueError("A section cannot appear twice in the sidebar.")
        return self

    @field_validator("section_order")
    @classmethod
    def complete_order(cls, value: list[SectionKey]) -> list[SectionKey]:
        if value and (len(value) != len(get_args(SectionKey)) or len(set(value)) != len(value)):
            raise ValueError("Include each resume section exactly once.")
        return value

    hidden_projects: list[str] = Field(
        default_factory=list, max_length=40, exclude_if=lambda v: not v
    )


class DraftRequest(ApiSchema):
    quick_step: int | None = Field(default=None, ge=1, le=5)
    expected_updated_at: datetime | None = None
    expected_profile_revision: str | None = None
    template_key: TemplateKey
    content: StructuredResume
    #: Omitted by an app from before 2026-12-03: the stored style is kept.
    style: DraftStyle | None = None


class OwnWords(ApiSchema):
    """What they typed about one job or project, and the lines made from it.
    Matched by its words, never by position, so entries can move."""

    section: Literal["experience", "projects"]
    own: str
    polished: list[str]


class DraftResponse(ApiSchema):
    #: Three ways to improve how it is written. Theirs only (2026-12-28).
    points: list[ResumePoint] = Field(default_factory=list)
    #: False once they edited what the points are about.
    points_current: bool = False
    own_words: list[OwnWords] = Field(default_factory=list)
    quick_step: int | None = None
    profile_revision: str | None = None
    draft_conflicts: list[str] = Field(default_factory=list)
    template_key: TemplateKey
    content: StructuredResume
    style: DraftStyle = Field(default_factory=DraftStyle)
    #: Whether the candidate has a profile photo to show. False means the
    #: photo switch has nothing to print until they add one (`/profile/photo`).
    photo_available: bool = False
    #: Whether the returned content is already stored. False for a first draft
    #: or when a masked phone in an older draft was replaced on read.
    saved: bool
    updated_at: datetime | None = None
    first_downloaded_at: datetime | None = None
    last_downloaded_at: datetime | None = None
    download_count: int = 0
    #: The resume version this draft last became, if any.
    pushed_version_id: uuid.UUID | None = None
    pushed_at: datetime | None = None
    #: True when the draft is unchanged since it became that version: pushing
    #: again would write nothing new.
    pushed_is_current: bool = False
    #: True when a CV was uploaded, pasted or corrected after the draft last
    #: caught up with the candidate's resume (2026-10-22). The draft is left
    #: as it is -- it holds the candidate's own edits -- and the editor offers
    #: `POST /draft/reset` to refill from the newer CV, or `POST /draft/keep`
    #: to keep the draft and stop asking. Pushing clears it too.
    out_of_date: bool = False
    #: That newer CV, when `out_of_date`.
    newer_resume_version_id: uuid.UUID | None = None
    newer_resume_at: datetime | None = None


class FromResumeRequest(ApiSchema):
    resume_version_id: uuid.UUID
    replace: bool = False


class FromResumeResponse(ApiSchema):
    readable: bool
    draft: DraftResponse | None = None


class PreviewRequest(DraftRequest):
    """Unsaved content is fine: this is the editor's right-hand pane. A
    missing `style` draws the template's own look (no photo)."""

    #: PNG only since 2026-12-03: the renderer draws PDF and pdfium
    #: rasterises it. `svg` is refused (422).
    format: Literal["png"] = "png"


class PreviewResponse(ApiSchema):
    #: Base64, one per page, at most ten.
    pages: list[str]
    mime: Literal["image/png"]
    page_count: int = Field(ge=1)


class PointsResponse(ApiSchema):
    """`UNAVAILABLE` is an answer, not an error: say so and let them carry on."""

    status: Literal["READY", "UNAVAILABLE"]
    points: list[ResumePoint] = Field(default_factory=list)


class PolishResponse(ApiSchema):
    status: Literal["READY", "UNAVAILABLE"]
    #: Only what got better. The draft itself is not changed: the screen puts
    #: these in and saves, because they may be typing the next answer.
    entries: list[OwnWords] = Field(default_factory=list)
    #: To offer, never added for them.
    skills: list[str] = Field(default_factory=list)


class PushResponse(ApiSchema):
    """The draft became a resume version: unconfirmed, and not scored until
    the candidate confirms it after paying."""

    resume_version_id: uuid.UUID
    resume_file_id: uuid.UUID | None
    #: False when the draft was unchanged and its existing version came back.
    created: bool
    confirmed: bool = False
