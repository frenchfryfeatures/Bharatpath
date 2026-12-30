"""Fill only missing progress numbers, without completing profiles on a student's behalf."""

import asyncio

from sqlalchemy import select

from app.core.db import get_session_factory
from app.core.metadata import load_all_models
from app.modules.candidate.career import progress, stored_details
from app.modules.candidate.models import CandidateProfile


async def backfill() -> int:
    load_all_models()
    factory = get_session_factory()
    total = 0
    while True:
        async with factory() as session, session.begin():
            rows = (
                await session.scalars(
                    select(CandidateProfile)
                    .where(CandidateProfile.profile_percent.is_(None))
                    .order_by(CandidateProfile.user_id)
                    .limit(250)
                    .with_for_update()
                )
            ).all()
            if not rows:
                return total
            for profile in rows:
                details = stored_details(profile.career, profile.city)
                profile.profile_percent, _ = progress(details, profile.full_name)
            total += len(rows)


if __name__ == "__main__":
    print(f"Filled {asyncio.run(backfill())} profile percentages.")
