"""Taking the sound out of a video answer, with the real tool where there is one."""

from __future__ import annotations

import asyncio
import shutil
import subprocess
from pathlib import Path

import pytest

from app.modules.ai_interviews import sound
from app.settings import get_settings

needs_ffmpeg = pytest.mark.skipif(
    shutil.which(get_settings().ffmpeg_path) is None, reason="ffmpeg is not installed"
)


def _film(path: Path, *, container: str, video: str, audio: str | None) -> None:
    command = ["ffmpeg", "-loglevel", "error", "-y"]
    command += ["-f", "lavfi", "-i", "testsrc=size=320x240:rate=10:duration=2"]
    if audio:
        command += ["-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:a", audio]
    command += ["-c:v", video, "-shortest", "-f", container, str(path)]
    subprocess.run(command, check=True)


def _streams(path: Path) -> list[str]:
    command = ["ffprobe", "-loglevel", "error", "-show_entries", "stream=codec_type"]
    command += ["-of", "csv=p=0", str(path)]
    done = subprocess.run(command, check=True, capture_output=True, text=True)
    return done.stdout.split()


@needs_ffmpeg
@pytest.mark.parametrize(
    ("container", "video", "audio", "mime", "heard_as"),
    [
        ("webm", "libvpx", "libopus", "video/webm", "audio/webm"),
        ("mp4", "libx264", "aac", "video/mp4", "audio/mp4"),
    ],
)
async def test_only_the_sound_comes_out(
    tmp_path: Path, container: str, video: str, audio: str, mime: str, heard_as: str
) -> None:
    film = tmp_path / "answer"
    _film(film, container=container, video=video, audio=audio)
    taken = await sound.extract(film, mime=mime)
    assert taken is not None and taken[1] == heard_as
    (tmp_path / "check").write_bytes(taken[0])
    streams = await asyncio.to_thread(_streams, tmp_path / "check")
    assert streams == ["audio"], "no picture leaves with it"


@needs_ffmpeg
async def test_a_silent_film_and_a_broken_one_are_nothing_to_hear(tmp_path: Path) -> None:
    film = tmp_path / "answer"
    _film(film, container="webm", video="libvpx", audio=None)
    assert await sound.extract(film, mime="video/webm") is None
    film.write_bytes(b"\x1a\x45\xdf\xa3" + b"not a film" * 500)
    assert await sound.extract(film, mime="video/webm") is None


@needs_ffmpeg
async def test_a_file_that_names_another_file_is_not_followed(tmp_path: Path) -> None:
    """A playlist dressed as a video would have the tool open what it names."""
    secret = tmp_path / "secret"
    _film(secret, container="webm", video="libvpx", audio="libopus")
    film = tmp_path / "answer"
    film.write_text(f"ffconcat version 1.0\nfile '{secret.as_posix()}'\n")
    assert await sound.extract(film, mime="video/webm") is None


async def test_without_the_tool_the_answer_is_simply_not_heard(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    missing = get_settings().model_copy(update={"ffmpeg_path": "no-such-tool-anywhere"})
    monkeypatch.setattr(sound, "get_settings", lambda: missing)
    film = tmp_path / "answer"
    film.write_bytes(b"\x1a\x45\xdf\xa3" + b"x" * 100)
    assert await sound.extract(film, mime="video/webm") is None
