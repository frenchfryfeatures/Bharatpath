"""Shared, candidate-bound retrieval and presentation for the second ranking policy."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.pagination import IST
from app.core.tenant import TenantContext
from app.modules.employer import service as employers
from app.settings import get_settings

from . import repository, semantic
from .details import parse_stored
from .domain import (
    MatchTerms,
    apply_rank,
    experience_asked,
    feed_sort_key,
    meets_experience,
    skill_key,
)
from .models import JobExposure
from .ranking import VERSION, Listing, Ranked, band, occupation, order, rank
from .schemas import RecommendedJobs


def qualifies(query: str, f: Listing, sem: float) -> bool:
    facts = f.facts
    text = " ".join(
        (
            facts.title,
            f.company,
            facts.location or "",
            facts.description,
            *facts.skills,
            *facts.preferred_skills,
            *facts.responsibilities,
        )
    ).lower()
    skills = {skill_key(s) for s in [*facts.skills, *facts.preferred_skills]}
    return (
        all(word in text or skill_key(word) in skills for word in query.lower().split())
        or skill_key(query) in skills
        or occupation(facts.title, query) >= 65
        or sem >= 65
    )


async def collect(
    session: AsyncSession,
    ctx: TenantContext,
    *,
    mode: str,
    query: str = "",
    location: str | None = None,
    work_mode: str | None = None,
    skill: str | None = None,
    salary: int | None = None,
    experience: int | None = None,
    eligible: bool = False,
    exclude: bool = True,
    sort: str = "relevant",
    reference: uuid.UUID | None = None,
    external: list[Listing] | None = None,
    floor: int = 0,
    chat_terms: MatchTerms | None = None,
) -> tuple[list[Ranked], bool]:
    from . import service as jobs

    user = await jobs.bind_candidate(session, ctx)
    score = await jobs.current_score(session, user_id=user)
    city, state, career = await repository.candidate_matching_snapshot(session, candidate_id=user)
    profile = jobs._profile_terms_from_career(city, career, state)
    preferred = jobs.preferred_roles(career)
    have = jobs.candidate_experience_months(career)
    now = datetime.now(UTC)
    today = now.astimezone(IST).date()
    if mode == "profile" and not profile:
        return [], False
    weights = await jobs.ranking_weights(session)
    config = get_settings()
    hidden = set()
    companies = set()
    for event in await session.scalars(
        select(JobExposure).where(
            JobExposure.candidate_id == user, JobExposure.feedback.in_(["dismiss", "hide_company"])
        )
    ):
        if event.feedback == "dismiss":
            hidden.add(event.listing_id)
        else:
            companies.add(event.company_key)
    history = (
        await repository.interests(session, user) if sort == "relevant" and not reference else []
    )
    if mode == "similar" and not any(h.kind == "apply" for h in history):
        return [], False
    raw = await repository.inventory(
        session,
        candidate_id=user,
        score=score,
        have=have,
        eligible=eligible,
        exclude=exclude,
        location=location,
        work_mode=work_mode,
        salary=salary,
        experience=experience,
        today=today.isoformat(),
    )
    names = await employers.public_names(session, tenant_ids=list({j.tenant_id for j in raw}))
    items = [
        Listing(
            j.id,
            names.get(j.tenant_id, ""),
            str(j.tenant_id),
            j.published_at or j.created_at,
            jobs.job_facts(j),
            j,
            apply_rank(
                min_score=j.min_score, score=score, experience_met=jobs._experience_met(j, have)
            ),
        )
        for j in raw
    ]
    items.extend(external or [])
    past = await repository.jobs_by_id(session, job_ids=[h.job_id for h in history])
    lookup = {j.id: jobs.job_facts(j) for j in past}
    lookup.update({item.id: item.facts for item in items if item.external})
    signals = []
    for h in history:
        if h.job_id in lookup:
            age = (now - h.at).days
            decay = 1 if age <= 7 else 0.7 if age <= 30 else 0.4 if age <= 60 else 0.2
            signals.append(
                (
                    lookup[h.job_id],
                    decay * {"apply": 1, "save": 0.8, "view": 0.4}[h.kind],
                    h.kind == "apply",
                )
            )
    base = None
    if reference:
        source = await repository.get_board_job(session, job_id=reference)
        if not source:
            raise jobs.JobNotFoundError()
        base = jobs.job_facts(source)
    vectors = (
        await semantic.nearest(session, profile, query, reference)
        if query or sort == "relevant"
        else {}
    )
    required = {skill_key(s) for s in (skill or "").split(",") if s.strip()}
    ranked = []
    content_cache: dict[int, set[str]] = {}
    for item in items:
        if item.id == reference or item.id in hidden or item.company_key in companies:
            continue
        facts = item.facts
        if required and not any(
            skill_key(s) in required for s in (*facts.skills, *facts.preferred_skills)
        ):
            continue
        if (
            query
            and not qualifies(query, item, vectors.get(item.id, 0))
            and (
                not chat_terms
                or not (
                    chat_terms.skills
                    & {skill_key(s) for s in (*facts.skills, *facts.preferred_skills)}
                )
            )
        ):
            continue
        if sort == "count":
            ranked.append(Ranked(item, 0, {}, [], [], []))
            continue
        if item.external and not meets_experience(
            have_months=have,
            minimum_months=experience_asked(facts.title, facts.experience_min_months),
        ):
            item.group = 2
        r = rank(
            item,
            profile=profile,
            preferred=preferred,
            weights=weights,
            signals=signals,
            now=now,
            mode=mode,
            query=query,
            reference=base,
            semantic=vectors.get(item.id),
            content_cache=content_cache,
        )
        if chat_terms:
            r.matched = [s for s in facts.skills if skill_key(s) in chat_terms.skills]
        if mode == "profile" and r.features.get("profile", 0) < max(
            config.job_profile_floor, floor
        ):
            continue
        if mode == "similar" and r.features.get("applied", 0) < max(
            config.job_similar_floor, floor
        ):
            continue
        if mode == "detail" and r.features.get("related", 0) < config.job_similar_floor:
            continue
        if mode == "chat" and query and r.features.get("intent", 0) < floor:
            continue
        ranked.append(r)
    if sort == "count":
        return ranked, True
    if sort == "relevant":
        return order(ranked), True

    def key(r: Ranked) -> tuple[int, int, int, int, int]:
        row = r.job.row
        deadline = (
            (row.valid_through.astimezone(IST).date() if row.valid_through else None)
            if r.job.external
            else parse_stored(row.details).application.deadline
        )
        return feed_sort_key(
            sort,
            posted=r.job.posted,
            deadline=deadline,
            source=int(r.job.external),
            ident=r.job.id,
            today=today,
        )

    return sorted(ranked, key=key), True


async def present(
    session: AsyncSession, ctx: TenantContext, results: list[Ranked], surface: str, offset: int
) -> list[Any]:
    from . import service as jobs

    if not results:
        return []
    user = ctx.user_id
    native = [r for r in results if not r.job.external]
    cards = (
        await jobs._recommended(
            session,
            [(r.job.row, tuple(r.matched), tuple(r.reasons)) for r in native],
            score=await jobs.current_score(session, user_id=user),
            candidate_id=user,
        )
        if native
        else []
    )
    from app.modules.applications import service as applications

    states = (
        await applications.states_for_jobs(session, ctx=ctx, job_ids=[c.id for c in cards])
        if cards
        else {}
    )
    by_id = {c.id: c.model_copy(update=states.get(c.id, {})) for c in cards}
    batch = uuid.uuid4()
    output = []
    for i, r in enumerate(results, offset + 1):
        job = r.job
        card = job.row if job.external else by_id[job.id]
        match = band(r.features.get("badge_fit", 0))
        if job.external and match == "Low" and not job.facts.skills:
            match = None  # It names no skills to compare, so "Low match" would be a guess.
        fields: dict[str, Any] = {"match_band": match, "fit_reasons": r.reasons}
        if not job.external:
            fields["missing_skills"] = r.missing
        if get_settings().job_ranking_events and get_settings().job_ranking_v2:
            token = uuid.uuid4()
            fields["exposure_id"] = token
            session.add(
                JobExposure(
                    id=token,
                    candidate_id=user,
                    listing_id=job.id,
                    company_key=job.company_key,
                    batch_id=batch,
                    position=i,
                    surface=surface,
                    version=VERSION,
                    external=job.external,
                    features={**r.features, "rank_score": round(r.score, 2)},
                )
            )
        output.append(card.model_copy(update=fields))
    await session.flush()
    return output


async def suggestions(
    session: AsyncSession,
    ctx: TenantContext,
    mode: str,
    *,
    limit: int,
    offset: int = 0,
    surface: str = "",
    **filters: Any,
) -> RecommendedJobs:
    results, basis = await collect(session, ctx, mode=mode, eligible=True, **filters)
    page = results[offset : offset + limit]
    return RecommendedJobs(
        items=await present(session, ctx, page, surface or mode, offset),
        has_basis=basis,
        next_offset=offset + limit if len(results) > offset + limit else None,
    )


async def record(
    session: AsyncSession, ctx: TenantContext, event: str, ids: list[uuid.UUID]
) -> None:
    from .service import bind_candidate

    user = await bind_candidate(session, ctx)
    if not get_settings().job_ranking_events:
        return
    if event == "reset":
        await session.execute(delete(JobExposure).where(JobExposure.candidate_id == user))
        session.add(
            JobExposure(
                candidate_id=user,
                listing_id=None,
                company_key="",
                batch_id=uuid.uuid4(),
                position=0,
                surface="reset",
                version=VERSION,
                external=False,
                features={},
                feedback="reset",
            )
        )
        await session.flush()
        return
    stmt = update(JobExposure).where(
        JobExposure.candidate_id == user,
        JobExposure.id.in_(ids),
        JobExposure.listing_id.is_not(None),
    )
    if event in ("seen", "open"):
        stmt = stmt.values(seen_at=func.coalesce(JobExposure.seen_at, func.now()))
        if event == "open":
            stmt = stmt.values(opened_at=func.coalesce(JobExposure.opened_at, func.now()))
    else:
        stmt = stmt.values(feedback=event, seen_at=func.coalesce(JobExposure.seen_at, func.now()))
    await session.execute(stmt)
