"""Read-only sections for a saved version without a viewable PDF."""

from __future__ import annotations

import re
from typing import Any

from app.modules.resume.structuring import StructuredResume


def _lines(value: str) -> list[str]:
    return [line.strip() for line in value.splitlines() if line.strip()]


def _period(start: str, end: str) -> str:
    return " to ".join(filter(None, (start, end)))


def _entry(
    title: str = "",
    *,
    meta: tuple[str, ...] = (),
    body: str = "",
    bullets: list[str] | None = None,
    tags: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "title": title,
        "meta": [v for v in meta if v],
        "paragraphs": _lines(body),
        "bullets": [re.sub(r"^[-•*]\s+", "", v.strip()) for v in bullets or [] if v.strip()],
        "tags": [v for v in tags or [] if v.strip()],
    }


def preview_sections(doc: StructuredResume | None, text: str) -> list[dict[str, Any]]:
    """Use only the saved document, never the candidate's newer profile or private draft."""
    sections: list[dict[str, Any]] = []

    def add(heading: str, *items: dict[str, Any]) -> None:
        entries = [item for item in items if any(item.values())]
        if entries:
            sections.append({"heading": heading, "entries": entries})

    if doc:
        add("Personal details", _entry(doc.full_name, meta=(doc.headline, doc.location)))
        contacts = doc.contacts.model_dump(exclude={"others"})
        links = [v for v in contacts.values() if v]
        links.extend(
            ": ".join(filter(None, (link.label, link.url))) for link in doc.contacts.others
        )
        add("Contact and links", _entry(body="\n".join(links)))
        add("Summary", _entry(body=doc.summary))
        add(
            "Experience",
            *[
                _entry(
                    " at ".join(filter(None, (e.job_title, e.company))),
                    meta=(
                        _period(e.start_date, "Present" if e.is_current else e.end_date),
                        e.location,
                        e.employment_type,
                    ),
                    body=e.description,
                    bullets=e.highlights,
                    tags=e.skills_used,
                )
                for e in doc.experience
            ],
        )
        add(
            "Education",
            *[
                _entry(
                    " · ".join(filter(None, (e.qualification, e.field_of_study))),
                    meta=(e.institution, e.location, _period(e.start_date, e.end_date), e.grade),
                    body=e.description,
                )
                for e in doc.education
            ],
        )
        add("Skills", _entry(tags=doc.skills))
        add(
            "Projects",
            *[
                _entry(
                    p.name,
                    meta=(p.role, _period(p.start_date, p.end_date)),
                    body="\n".join((p.description, p.url)),
                    tags=p.technologies,
                )
                for p in doc.projects
            ],
        )
        add(
            "Certifications",
            *[
                _entry(
                    c.name,
                    meta=(c.issuer, _period(c.issue_date, c.expiry_date), c.credential_id),
                    body=c.url,
                )
                for c in doc.certifications
            ],
        )
        add(
            "Languages",
            _entry(
                tags=[
                    " · ".join(filter(None, (lang.name, lang.proficiency)))
                    for lang in doc.languages
                ]
            ),
        )
        add("Achievements", _entry(bullets=doc.achievements))
        add("Interests", _entry(tags=doc.interests))
        for section in doc.other_sections:
            add(section.heading or "Other", _entry(bullets=section.items))
    if sections:
        return sections

    # Older files sometimes contain only extracted text. Split known headers,
    # keeping unknown lines in their original order, including repeated headings.
    heading = "Resume details"
    entries: list[dict[str, Any]] = []
    for line in _lines(text):
        match = re.fullmatch(
            r"(full name|name|headline|location|contacts?|personal details|summary|"
            r"professional summary|profile|objective|(?:work |professional )?experience|"
            r"education|(?:technical |key )?skills|projects|certifications|languages|"
            r"achievements|interests|awards|additional information|other sections)"
            r"(?:\s*:\s*(.*))?",
            line,
            re.IGNORECASE,
        )
        if match:
            add(heading, *entries)
            entries = []
            heading = match[1].capitalize()
            line = match[2] or ""
        if not line:
            continue
        if re.match(r"^[-•*]\s+", line):
            if not entries or not entries[-1]["bullets"]:
                entries.append(_entry())
            entries[-1]["bullets"].append(line[1:].strip())
        else:
            entries.append(_entry(body=line))
    add(heading, *entries)
    return sections
