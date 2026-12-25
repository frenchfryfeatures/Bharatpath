"""ai_interviews - the sound of a stored answer, for speech-to-text.

An audio answer is its own sound. A video answer has its sound copied out, not
re-encoded, by `ffmpeg`, so **no picture ever reaches the speech service**.

The file came from a stranger. It is opened from our own disk, as the container
our own check found, with every other way in switched off: a video file can name
other files and addresses, and none of them is ours to fetch.
"""

from __future__ import annotations

import asyncio
import contextlib
import tempfile
from pathlib import Path

from app.core import storage
from app.core.logging import get_logger
from app.modules.ai_interviews.domain import KIND_AUDIO, max_bytes
from app.settings import get_settings

logger = get_logger(__name__)

#: `ffmpeg`'s name for each container we store, and what its sound becomes.
_CONTAINERS = {
    "video/webm": ("matroska", "webm", "audio/webm"),
    "video/mp4": ("mov", "mp4", "audio/mp4"),
}


async def sound_of(*, bucket: str, key: str, mime: str) -> tuple[bytes, str] | None:
    """`(audio, mime)`, or None when there is nothing to hear or no tool."""
    if mime not in _CONTAINERS:
        audio = await storage.read_whole_object(
            bucket=bucket, key=key, max_bytes=max_bytes(KIND_AUDIO)
        )
        return (audio, mime) if audio else None
    with tempfile.TemporaryDirectory(prefix="ai-interview-") as folder:
        video = Path(folder) / "answer"
        await storage.download_object(bucket=bucket, key=key, path=str(video))
        return await extract(video, mime=mime)


async def extract(video: Path, *, mime: str) -> tuple[bytes, str] | None:
    reads, writes, sound_mime = _CONTAINERS[mime]
    out = video.with_name("sound")
    try:
        process = await asyncio.create_subprocess_exec(
            get_settings().ffmpeg_path,
            *("-nostdin", "-hide_banner", "-loglevel", "error", "-y"),
            *("-protocol_whitelist", "file", "-f", reads, "-i", str(video)),
            *("-map", "0:a:0", "-vn", "-sn", "-dn", "-c:a", "copy", "-f", writes, str(out)),
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
    except OSError:
        logger.warning("ai_interview_sound_tool_missing")
        return None
    try:
        code = await process.wait()
    except asyncio.CancelledError:
        with contextlib.suppress(ProcessLookupError):
            process.kill()
        await process.wait()
        raise
    if code != 0 or not out.exists():
        logger.warning("ai_interview_sound_not_taken", code=code)
        return None
    audio = await asyncio.to_thread(out.read_bytes)
    return (audio, sound_mime) if audio else None
