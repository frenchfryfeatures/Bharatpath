"""Versioned settings shared by the console and runtime readers."""

from datetime import datetime
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.models import ConfigValue


async def current_config(session: AsyncSession, *, key: str, now: datetime) -> ConfigValue | None:
    result = await session.execute(
        select(ConfigValue)
        .where(ConfigValue.key == key, ConfigValue.effective_from <= now)
        .order_by(ConfigValue.version.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def append_config(
    session: AsyncSession, *, key: str, value: dict[str, Any], effective_from: datetime, note: str
) -> int:
    """The next version of `key`, never an update of the last. Serialised per
    key, so two staff flipping the switch at once write two versions rather
    than colliding on `uq_config_key_version`."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"config_values:{key}"},
    )
    version = int(
        await session.scalar(
            text("SELECT coalesce(max(version), 0) + 1 FROM config_values WHERE key = :k"),
            {"k": key},
        )
    )
    session.add(
        ConfigValue(key=key, value=value, version=version, effective_from=effective_from, note=note)
    )
    await session.flush()
    return version
