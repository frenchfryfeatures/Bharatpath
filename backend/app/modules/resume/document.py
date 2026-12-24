"""Lossless document writes use the same schema and scoring projection as the builder."""

import json
from typing import Any

from app.core.errors import ValidationError
from app.modules.resume.structured_text import render_structured_resume
from app.modules.resume.structuring import SCHEMA_VERSION, StructuredResume
from app.modules.resume_builder import domain


def document_payload(document: StructuredResume) -> dict[str, Any]:
    data = document.model_dump(mode="json")
    # The builder's own codes, which every client has words for. Not its error
    # classes: importing its service from here would lead the add-ons to scoring.
    if len(json.dumps(data, ensure_ascii=False)) > domain.MAX_CONTENT_CHARS:
        raise ValidationError(
            code="resume_builder_too_long",
            title="This resume is longer than a resume can be",
            params={"max_chars": domain.MAX_CONTENT_CHARS},
        )
    if personal := domain.personal_detail_fields(data):
        raise ValidationError(
            code="resume_builder_personal_detail",
            title="Date of birth, age, gender, marital status and family details are not shown",
            params={"fields": personal},
        )
    if dates := domain.malformed_date_fields(data):
        raise ValidationError(
            code="resume_builder_invalid_date",
            title="Use valid dates in order with year, month or day precision",
            params={"fields": dates},
        )
    fields = domain.scoring_fields(data)
    return {
        **fields,
        "raw_text": render_structured_resume(fields),
        "structured_resume": {
            "status": "READY",
            "reason": "typed_by_candidate",
            "data": data,
            "model_id": None,
            "prompt_version": None,
            "schema_version": SCHEMA_VERSION,
        },
    }
