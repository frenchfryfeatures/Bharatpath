"""interview - what looks at a video interview's photos

A provider describes photos in the closed lists of `visual_domain.PHOTO_FIELDS`
and nothing else. It is given pictures and their ids: no name, no question, no
answer, no score, nothing about the person.

**No provider by default, and no fallback.** With none configured, video is not
offered at all (`visual_service.video_is_on`), so nobody pays for a review that
cannot run.
"""

from __future__ import annotations

import io
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Final, Protocol

from PIL import Image, ImageOps, UnidentifiedImageError

from app.settings import get_settings

#: The longest side sent to the model: a 3:4 photo becomes 384x512, 231 tokens.
MAX_EDGE_PX: Final = 512
MAX_SOURCE_PIXELS: Final = 12_000_000


class VisionUnavailableError(Exception):
    """Not reached, throttled or failing. The review is tried again later."""


@dataclass(frozen=True, slots=True)
class Photo:
    photo_id: str
    jpeg: bytes


@dataclass(frozen=True, slots=True)
class VisionReply:
    #: The model's JSON, for `visual_domain.parse_observations` to accept or
    #: refuse. Empty when it answered unusably.
    raw: dict[str, Any]
    input_tokens: int | None = None
    output_tokens: int | None = None


class VisionProvider(Protocol):
    name: str
    model_id: str
    prompt_version: str

    async def describe(self, *, photos: Sequence[Photo]) -> VisionReply: ...


def prepare_photo(raw: bytes) -> bytes | None:
    """A stored photo as the model gets it: decoded, upright, small, and
    written again, which drops every byte of metadata -- the place it was taken
    included. None for anything that is not a picture."""
    try:
        with Image.open(io.BytesIO(raw)) as opened:
            if opened.width * opened.height > MAX_SOURCE_PIXELS or opened.format != "JPEG":
                return None
            image = ImageOps.exif_transpose(opened) or opened
            image.thumbnail((MAX_EDGE_PX, MAX_EDGE_PX))
            out = io.BytesIO()
            image.convert("RGB").save(out, format="JPEG", quality=80)
            return out.getvalue()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError):
        return None


class UnconfiguredVisionProvider:
    name = "none"
    model_id = "none"
    prompt_version = "none"

    async def describe(self, *, photos: Sequence[Photo]) -> VisionReply:
        raise VisionUnavailableError("unconfigured")


class StubVisionProvider:
    """Describes every photo the same way: fine, but with a window behind the
    student, so a report has something to show. Local work and tests only."""

    name = "stub"
    model_id = "stub-vision"
    prompt_version = "stub-1"

    async def describe(self, *, photos: Sequence[Photo]) -> VisionReply:
        return VisionReply(
            {
                "photos": [
                    {
                        "photo_id": photo.photo_id,
                        "unusable_reason": "none",
                        "other_faces": "none",
                        "real_people": "one",
                        "posture": "upright",
                        "facing": "towards_camera",
                        "eyes": "towards_screen",
                        "framing": "good",
                        "camera_height": "eye_level",
                        "lighting": "bright_behind",
                        "background": "tidy",
                        "attire": "ready",
                        "distractions": [],
                        "detail": "Bright window behind the chair",
                        "confidence": "high",
                    }
                    for photo in photos
                ]
            }
        )


@lru_cache(maxsize=1)
def get_vision_provider() -> VisionProvider:
    settings = get_settings()
    if settings.interview_vision_provider == "openai":
        # Imported here: `openai_vision` imports this module.
        from app.modules.interview.openai_vision import OpenAIVisionProvider

        return OpenAIVisionProvider(model_id=settings.interview_vision_model_id)
    if settings.interview_vision_provider == "stub":
        return StubVisionProvider()
    return UnconfiguredVisionProvider()
