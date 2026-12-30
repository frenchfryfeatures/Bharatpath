"""privacy - data access

Export and deletion requests, DSR tracking.

All database access for this module lives here. Private to the module:
no other module may import it (import-linter contract `module-privacy`).

**The erasure itself is not in this file, and not in any file.** It is
`erase_candidate(uuid)`, a SECURITY DEFINER function in the baseline
migration, and this module calls it. Three reasons, in order of how much they
matter:

  * The application role deliberately holds no DELETE on `scores`,
    `course_completions`, `device_checks` or `application_events` -- that is
    invariant 3 and the append-only event logs, proved by
    `test_scores_are_insert_only` rather than assumed. Granting DELETE so the
    erasure could run as the app role would trade a legal requirement for a
    different legal requirement.
  * An erasure that reaches thirty tables must be one transaction. Half an
    erasure is not a smaller erasure, it is a corrupt account.
  * A cascade assembled in Python from a table of column names is a cascade
    nobody can read before running it. Written out longhand in SQL, it can be
    reviewed by somebody who does not know this codebase -- which is exactly
    who will review it.

The export reads through ordinary queries here, because an export reads and
the app role may read.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Interval, bindparam, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.modules.privacy.domain import ERASURE_CUT_OFF_AFTER
from app.modules.privacy.models import DsrRequest


async def create_request(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    type_: str,
    due_at: datetime,
) -> DsrRequest:
    row = DsrRequest(user_id=user_id, type=type_, state="RECEIVED", due_at=due_at)
    session.add(row)
    await session.flush()
    return row


async def get_request(
    session: AsyncSession, *, request_id: uuid.UUID, user_id: uuid.UUID
) -> DsrRequest | None:
    """One request, scoped to its owner.

    Scoped in the predicate rather than checked afterwards, so a request
    belonging to someone else is never loaded -- the same shape as the confirm
    gate, and for the same reason.
    """
    return (
        await session.execute(
            select(DsrRequest).where(DsrRequest.id == request_id, DsrRequest.user_id == user_id)
        )
    ).scalar_one_or_none()


async def list_requests(session: AsyncSession, *, user_id: uuid.UUID) -> list[DsrRequest]:
    return list(
        (
            await session.execute(
                select(DsrRequest)
                .where(DsrRequest.user_id == user_id)
                .order_by(DsrRequest.created_at.desc())
            )
        )
        .scalars()
        .all()
    )


async def open_request_of_type(
    session: AsyncSession, *, user_id: uuid.UUID, type_: str
) -> DsrRequest | None:
    """An unfinished request of this kind, if there is one.

    One open request per kind per person. This is the friendly answer; the
    partial unique index `uq_dsr_one_open_per_type` is the real one, for the
    two requests that race past this read together.
    """
    return (
        (
            await session.execute(
                select(DsrRequest).where(
                    DsrRequest.user_id == user_id,
                    DsrRequest.type == type_,
                    DsrRequest.state.in_(("RECEIVED", "PROCESSING")),
                )
            )
        )
        .scalars()
        .first()
    )


async def set_state(
    session: AsyncSession,
    *,
    request_id: uuid.UUID,
    state: str,
    completed_at: datetime | None = None,
    export_s3_key: str | None = None,
    note: str | None = None,
    policy_version: str | None = None,
    manifest: dict[str, int] | None = None,
) -> None:
    """Move a request. The guard trigger refuses an illegal transition.

    `note` and `export_s3_key` are only ever set, never cleared to None by
    omission -- passing None leaves the stored value alone, because a state
    change that silently dropped the key to a finished export would make the
    archive unreachable and un-deletable.
    """
    values: dict[str, Any] = {"state": state}
    if completed_at is not None:
        values["completed_at"] = completed_at
    if export_s3_key is not None:
        values["export_s3_key"] = export_s3_key
    if note is not None:
        values["note"] = note
    if policy_version is not None:
        values["policy_version"] = policy_version
    if manifest is not None:
        values["manifest"] = manifest
    await session.execute(update(DsrRequest).where(DsrRequest.id == request_id).values(**values))


async def claim(
    session: AsyncSession,
    *,
    request_id: uuid.UUID,
    user_id: uuid.UUID,
    type_: str,
    from_state: str,
    to_state: str,
    completed_at: datetime | None = None,
    note: str | None = None,
) -> bool:
    """Move a request only if it is still where the caller last saw it.

    A conditional UPDATE, not a read followed by a write: two sweeps, or a
    sweep and a withdrawal, reading RECEIVED at the same moment would both
    proceed on a read. Here exactly one UPDATE matches, and the other learns
    it lost by getting no row back.
    """
    result = await session.execute(
        update(DsrRequest)
        .where(
            DsrRequest.id == request_id,
            DsrRequest.user_id == user_id,
            DsrRequest.type == type_,
            DsrRequest.state == from_state,
        )
        .values(
            state=to_state,
            completed_at=completed_at if completed_at is not None else DsrRequest.completed_at,
            note=note if note is not None else DsrRequest.note,
        )
        .returning(DsrRequest.id)
    )
    return result.scalar_one_or_none() is not None


async def clear_export_key(session: AsyncSession, *, request_id: uuid.UUID) -> None:
    """Forget where an expired archive was. Called after the object is gone."""
    await session.execute(
        update(DsrRequest).where(DsrRequest.id == request_id).values(export_s3_key=None)
    )


async def clear_export_keys_for_user(session: AsyncSession, *, user_id: uuid.UUID) -> None:
    """The same, for every archive this person ever had. Called by the erasure
    once the objects are gone, so the retained request rows keep saying that an
    export happened without saying where a copy of it used to be."""
    await session.execute(
        update(DsrRequest).where(DsrRequest.user_id == user_id).values(export_s3_key=None)
    )


async def reclaim_deletion(
    session: AsyncSession, *, request_id: uuid.UUID, user_id: uuid.UUID
) -> bool:
    """Take over a deletion that was claimed and then cut off.

    Conditional like `claim`: taking it moves `updated_at`, so of two sweeps
    only one matches. The database's clock on both sides, because it is the
    one that wrote the claim.
    """
    result = await session.execute(
        update(DsrRequest)
        .where(
            DsrRequest.id == request_id,
            DsrRequest.user_id == user_id,
            DsrRequest.type == "DELETE",
            DsrRequest.state == "PROCESSING",
            DsrRequest.updated_at <= func.now() - ERASURE_CUT_OFF_AFTER,
        )
        .values(updated_at=func.now())
        .returning(DsrRequest.id)
    )
    return result.scalar_one_or_none() is not None


async def claimed_at(session: AsyncSession, *, request_id: uuid.UUID) -> datetime:
    """When the claim just made was made. It names the claim: only its holder
    may give it up."""
    return (
        await session.execute(select(DsrRequest.updated_at).where(DsrRequest.id == request_id))
    ).scalar_one()


async def release_claim(
    session: AsyncSession, *, request_id: uuid.UUID, claimed_at: datetime, note: str
) -> bool:
    """Put a claimed request back, unless somebody else has it by now."""
    result = await session.execute(
        update(DsrRequest)
        .where(
            DsrRequest.id == request_id,
            DsrRequest.state == "PROCESSING",
            DsrRequest.updated_at == claimed_at,
        )
        .values(state="RECEIVED", note=note)
        .returning(DsrRequest.id)
    )
    return result.scalar_one_or_none() is not None


async def due_deletions(
    session: AsyncSession, *, now: datetime, limit: int
) -> list[tuple[uuid.UUID, uuid.UUID]]:
    """`(request_id, user_id)` for deletions past their grace period, and those
    an earlier sweep claimed and never finished.

    Ordered oldest first so a backlog drains in the order people asked, and
    limited so one sweep cannot hold a transaction open across every request
    ever made.
    """
    rows = await session.execute(
        text(
            """
            SELECT id, user_id
              FROM dsr_requests
             WHERE type = 'DELETE'
               AND (state = 'RECEIVED'
                    OR (state = 'PROCESSING' AND updated_at <= now() - :cut_off_after))
               AND created_at <= :cutoff
             ORDER BY created_at
             LIMIT :limit
            """
        ).bindparams(bindparam("cut_off_after", type_=Interval)),
        {"cutoff": now, "limit": limit, "cut_off_after": ERASURE_CUT_OFF_AFTER},
    )
    return [(r[0], r[1]) for r in rows.all()]


async def expired_exports(
    session: AsyncSession, *, now: datetime, limit: int
) -> list[tuple[uuid.UUID, str]]:
    """`(request_id, s3_key)` for archives that have outlived their retention."""
    rows = await session.execute(
        text(
            """
            SELECT id, export_s3_key
              FROM dsr_requests
             WHERE type = 'EXPORT'
               AND export_s3_key IS NOT NULL
               AND completed_at IS NOT NULL
               AND completed_at <= :cutoff
             ORDER BY completed_at
             LIMIT :limit
            """
        ),
        {"cutoff": now, "limit": limit},
    )
    return [(r[0], r[1]) for r in rows.all()]


# ---------------------------------------------------------------------------
# Erasure
# ---------------------------------------------------------------------------


async def sign_in_to_destroy(
    session: AsyncSession, *, user_id: uuid.UUID
) -> tuple[str, str] | None:
    """`(pool, cognito_sub)` for the account being erased, or None.

    **Read before the cascade, for the same reason as the S3 keys.**
    `erase_candidate` replaces `cognito_sub` with its SHA-256, so afterwards
    there is no identifier left to delete the Cognito user by -- only a hash
    that addresses nothing. Collecting it after the fact collects nothing.

    None when the row carries no subject at all: an account created by staff
    that nobody ever signed in to has a `users` row and no Cognito user, and
    there is nothing to destroy.
    """
    row = (
        await session.execute(
            text("SELECT pool, cognito_sub FROM users WHERE id = :user_id"),
            {"user_id": str(user_id)},
        )
    ).first()
    if row is None or not row.cognito_sub:
        return None
    return (str(row.pool), str(row.cognito_sub))


async def erasable_object_keys(
    session: AsyncSession, *, user_id: uuid.UUID
) -> list[tuple[str, str]]:
    """`(bucket_kind, key)` for every S3 object this person owns.

    **Read before the rows are deleted, not after.** The keys live on the rows
    the erasure destroys, so collecting them afterwards collects nothing and
    the objects stay in S3 with nothing pointing at them -- worse than before,
    because now nobody knows they are there.

    What the person sent themselves (`sent`) is asked for under both its keys:
    an upload never finished, or sent once more, is still where its link wrote
    it (`storage.take_upload`).
    """
    rows = await session.execute(
        text(
            """
            SELECT 'resumes' AS bucket, s3_key, true AS sent
              FROM resume_files
             WHERE user_id = :user_id
            UNION ALL
            -- An export archive is the whole of this person's record in one
            -- object. Leaving it behind for the expiry sweep to find would
            -- leave a complete copy of somebody we have just erased sitting
            -- in a bucket -- and that sweep has no schedule yet (E4).
            SELECT 'exports', d.export_s3_key, false
              FROM dsr_requests d
             WHERE d.user_id = :user_id
               AND d.export_s3_key IS NOT NULL
            UNION ALL
            SELECT 'interview_audio', a.s3_key, true
              FROM interview_answers a
              JOIN interview_sessions s ON s.id = a.session_id
             WHERE s.user_id = :user_id
               AND a.s3_key IS NOT NULL
            UNION ALL
            -- A question read aloud (2026-10-16). No row holds its key: it
            -- follows from the question row, as `interview.domain.
            -- question_audio_key` builds it, and a test holds the two equal.
            -- A question never played was never spoken, and deleting a key
            -- that is not there is something S3 answers without complaint.
            SELECT 'interview_audio',
                   'interview-audio/' || s.user_id || '/' || q.session_id
                   || '/questions/' || q.question_index,
                   false
              FROM interview_session_questions q
              JOIN interview_sessions s ON s.id = q.session_id
             WHERE s.user_id = :user_id
               AND q.source = 'MODEL'
            UNION ALL
            -- A video interview's photos (2026-12-23), for the few minutes one
            -- may still exist. `interview.visual_domain.photo_key` builds the
            -- same keys, and a test holds the two equal. They never leave the
            -- folder uploads land in, so there is no second key to ask for.
            SELECT 'interview_audio',
                   'uploads/interview-photos/' || s.user_id || '/' || c.session_id
                   || '/' || c.question_index || '/' || slot,
                   false
              FROM interview_photo_sets c
              JOIN interview_sessions s ON s.id = c.session_id
              CROSS JOIN LATERAL generate_series(0, c.photo_count - 1) AS slot
             WHERE s.user_id = :user_id
               AND c.photos_deleted_at IS NULL
            UNION ALL
            -- An employer's AI Interview (2026-12-24): each recorded answer and
            -- each question read aloud. No row holds a key;
            -- `ai_interviews.domain.recording_key` and `question_audio_key`
            -- build the same ones, and a test holds them equal. Every question
            -- asked is listed, stored or not: an upload never confirmed is
            -- still a file.
            SELECT 'employer_interviews',
                   'ai-interviews/' || w.candidate_id || '/' || w.interview_id
                   || '/' || part || '/' || w.question_index,
                   part = 'answers'
              FROM ai_interview_answers w
              JOIN ai_interviews i ON i.id = w.interview_id
              CROSS JOIN (VALUES ('answers'), ('questions')) AS parts (part)
             WHERE w.candidate_id = :user_id
               AND i.recordings_deleted_at IS NULL
            UNION ALL
            SELECT 'profile_images', p.s3_key, false
              FROM user_photos p
             WHERE p.user_id = :user_id
            """
        ),
        {"user_id": user_id},
    )
    keys: list[tuple[str, str]] = []
    for bucket, key, sent in rows.all():
        keys.append((bucket, key))
        if sent:
            keys.append((bucket, storage.incoming_key(key)))
    return keys


async def erase_candidate(
    session: AsyncSession, *, user_id: uuid.UUID, policy_version: str
) -> dict[str, int]:
    """Run the cascade. Returns rows destroyed, per table.

    One call to one SECURITY DEFINER function, so the whole erasure is one
    statement in one transaction: it either happened or it did not. The
    manifest it returns is recorded on the request and in the audit row, which
    is how "what exactly was deleted?" is answerable in three years without
    the data that would answer it.
    """
    row = await session.execute(
        text("SELECT erase_candidate(:user_id, :policy_version)"),
        {"user_id": user_id, "policy_version": policy_version},
    )
    manifest: Any = row.scalar_one()
    return dict(manifest) if isinstance(manifest, dict) else {}


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------

#: One query per export section. Written out rather than reflected, because an
#: export built by walking foreign keys exports whatever happens to be
#: reachable -- including, the first time somebody adds a column, an
#: employer's private notes. What is in an export is a decision, so it is a
#: list.
#:
#: Every one is scoped by `:user_id`. None of them selects a column named in
#: `domain.EXPORT_FORBIDDEN_FIELDS`, and a test asserts that against the
#: returned keys rather than against this text.
_EXPORT_QUERIES: dict[str, str] = {
    "job_exposures": (
        "SELECT listing_id, surface, position, created_at, seen_at, opened_at, feedback "
        "FROM job_exposures WHERE candidate_id=:user_id ORDER BY created_at"
    ),
    "profile_insights": (
        "SELECT day,metric,count FROM profile_insight_days "
        "WHERE candidate_id=:user_id ORDER BY day,metric"
    ),
    "account": """
        SELECT phone, email, locale, status, created_at
          FROM users WHERE id = :user_id
    """,
    "profile": """
        SELECT full_name, city, state_code, career, approved_version_id,
               profile_percent, updated_at
          FROM candidate_profiles WHERE user_id = :user_id
    """,
    "resume_checkpoints": """
        SELECT version_id, number, reason, restored_from, professional, publication,
               label, bookmarked, saved_at
          FROM resume_checkpoints WHERE user_id=:user_id ORDER BY number
    """,
    "resume_score_usage": """
        SELECT version_id, reserved_at, state FROM resume_score_usage
         WHERE user_id = :user_id ORDER BY reserved_at
    """,
    "resumes": """
        SELECT v.id, v.source, v.parsed, v.confirmed_at, v.created_at
          FROM resume_versions v WHERE v.user_id = :user_id
         ORDER BY v.created_at
    """,
    # The documents themselves, as listed back to them (2026-10-22): the
    # name their device gave each file is theirs. Not the storage key.
    "resume_files": """
        SELECT id, original_filename, mime, size_bytes, parse_status, uploaded_at
          FROM resume_files WHERE user_id = :user_id
         ORDER BY uploaded_at
    """,
    # The resume they were building (2026-10-13), and what they did with it.
    "resume_builder": """
        SELECT template_key, content, created_at, updated_at, first_downloaded_at,
               last_downloaded_at, download_count, pushed_version_id, pushed_at,
               synced_at, source_version_id, source_hash, quick_step,
               points, points_for
          FROM resume_builder_drafts WHERE user_id = :user_id
    """,
    # Their conversations with support (2026-11-26), every message in order.
    # A staff reply says SUPPORT, never which member of staff wrote it.
    "support": """
        SELECT 'BP-' || lpad(t.ticket_number::text, 6, '0') AS ticket,
               t.subject, t.topic, t.state, t.created_at AS thread_created_at,
               CASE WHEN m.author = 'USER' THEN 'YOU' ELSE 'SUPPORT' END AS author,
               m.body, m.created_at
          FROM support_threads t
          JOIN support_messages m ON m.thread_id = t.id
         WHERE t.user_id = :user_id
         ORDER BY t.created_at, m.created_at, m.id
    """,
    # The value, and nothing that explains it. `breakdown`,
    # `raw_model_response` and `extracted_features` are the reasoning, and the
    # client settled that the score is never explained to the candidate
    # (R11/Q12) -- an export is another door to the same room.
    "scores": """
        SELECT raw_value AS score, computed_at
          FROM scores WHERE user_id = :user_id
         ORDER BY computed_at
    """,
    "applications": """
        SELECT a.id, j.title, a.stage, a.created_at, a.interview_at,
               a.screening AS screening_answers,
               a.submission - 'score_id' AS submitted_details
          FROM applications a JOIN jobs j ON j.id = a.job_id
         WHERE a.candidate_id = :user_id
         ORDER BY a.created_at
    """,
    "subscriptions": """
        SELECT s.id, p.code AS plan, s.state, s.current_period_start, s.current_period_end
          FROM subscriptions s JOIN plans p ON p.id = s.plan_id
         WHERE s.subscriber_type = 'USER' AND s.subscriber_id = :user_id
         ORDER BY s.created_at
    """,
    "purchases": """
        SELECT id, purpose, amount_minor, currency, status, created_at
          FROM payments WHERE user_id = :user_id
         ORDER BY created_at
    """,
    "interviews": """
        SELECT s.id, s.mode, s.language, s.state, s.created_at, s.completed_at
          FROM interview_sessions s WHERE s.user_id = :user_id
         ORDER BY s.created_at
    """,
    # 2026-09-29. The questions written for them, which were written from
    # their CV and answers, so they are about the person.
    "interview_questions": """
        SELECT q.session_id, q.question_index, q.prompt, q.looking_for, q.kind, q.created_at
          FROM interview_session_questions q
          JOIN interview_sessions s ON s.id = q.session_id
         WHERE s.user_id = :user_id
         ORDER BY q.created_at, q.question_index
    """,
    # 2026-12-23. What they agreed to before the camera was used, and what was
    # seen in the photos. The photos themselves are gone.
    "interview_agreements": """
        SELECT kind, wording_version, agreed_at, withdrawn_at
          FROM interview_agreements WHERE user_id = :user_id ORDER BY agreed_at
    """,
    "interview_camera_consents": """
        SELECT c.session_id, c.wording_version, c.agreed_at, c.withdrawn_at
          FROM interview_video_consents c WHERE c.user_id = :user_id
         ORDER BY c.agreed_at
    """,
    "interview_camera": """
        SELECT p.session_id, p.question_index, p.state, p.photo_count, p.camera_off_seconds,
               p.observations, p.created_at, p.photos_deleted_at
          FROM interview_photo_sets p
          JOIN interview_sessions s ON s.id = p.session_id
         WHERE s.user_id = :user_id
         ORDER BY p.created_at
    """,
    # 2026-12-24. An employer's AI Interview: when they were asked, what they
    # agreed to, and the questions. Not whose question each was, which is the
    # employer's, and not the recordings: those are deleted on their day.
    "employer_interviews": """
        SELECT i.id, j.title AS job_title, i.state, i.kind, i.consent_version, i.consented_at,
               i.invited_at, i.started_at, i.submitted_at, i.ended_at, i.recordings_deleted_at
          FROM ai_interviews i JOIN jobs j ON j.id = i.job_id
         WHERE i.candidate_id = :user_id
         ORDER BY i.invited_at
    """,
    "employer_interview_questions": """
        SELECT w.interview_id, w.question_index, w.prompt, w.duration_ms, w.stored_at
          FROM ai_interview_answers w WHERE w.candidate_id = :user_id
         ORDER BY w.interview_id, w.question_index
    """,
    "courses": """
        SELECT m.course_code, l.title AS lesson, p.position_seconds, p.furthest_seconds,
               p.first_opened_at, p.completed_at
          FROM course_lesson_progress p
          JOIN course_lessons l ON l.id = p.lesson_id
          JOIN course_modules m ON m.id = l.module_id
         WHERE p.user_id = :user_id
         ORDER BY p.first_opened_at
    """,
    # Their results in each assessment (2026-12-21), submitted attempts only:
    # which, when, marks and the verdict. **Never the answers, the questions or
    # the reasons.** An archive is not a way to read an assessment, and what
    # they answered is erased with the attempt anyway.
    "course_assessments": """
        SELECT a.course_code, a.title AS assessment, t.number, t.marks_awarded,
               t.marks_total, t.percent, t.passed, t.submitted_at
          FROM course_assessment_attempts t
          JOIN course_assessments a ON a.id = t.assessment_id
         WHERE t.user_id = :user_id AND t.submitted_at IS NOT NULL
         ORDER BY t.submitted_at, t.number
    """,
    # Courses they opened and had not bought (2026-12-22). Dates, because dates
    # are all we keep.
    "course_interest": """
        SELECT course_code, first_viewed_at, last_viewed_at
          FROM course_views
         WHERE user_id = :user_id
         ORDER BY first_viewed_at, course_code
    """,
    # What employers sent them. Never which recruiter: that is the employer's.
    "messages": """
        SELECT m.application_id, m.kind, m.body, m.scheduled_at, m.link, m.created_at
          FROM application_messages m
          JOIN applications a ON a.id = m.application_id
         WHERE a.candidate_id = :user_id
         ORDER BY m.created_at
    """,
    # Organisations that invited them to a job, and their answer (2026-10-05).
    # Not a private SAVED row: `employer_shortlists_candidate_read` keeps those
    # from the candidate everywhere. Never which recruiter.
    "shortlists": """
        SELECT coalesce(e.legal_name, t.name) AS employer, j.title AS job, s.status,
               s.created_at, s.answered_at
          FROM employer_shortlists s
          JOIN tenants t ON t.id = s.tenant_id
          LEFT JOIN employers e ON e.tenant_id = s.tenant_id
          LEFT JOIN jobs j ON j.id = s.job_id
         WHERE s.candidate_id = :user_id
         ORDER BY s.created_at
    """,
    # The jobs they bookmarked (2026-12-01), as they saw them: title and
    # organisation. Whatever has happened to the job since.
    "saved_jobs": """
        SELECT j.title AS job, coalesce(e.legal_name, t.name) AS employer,
               s.created_at AS saved_at
          FROM saved_jobs s
          JOIN jobs j ON j.id = s.job_id
          JOIN tenants t ON t.id = j.tenant_id
          LEFT JOIN employers e ON e.tenant_id = j.tenant_id
         WHERE s.candidate_id = :user_id
         ORDER BY s.created_at
    """,
    # The companies they blocked (2026-12-29), as Support lists them.
    "blocked_employers": """
        SELECT coalesce(e.legal_name, t.name) AS employer, b.created_at AS blocked_at
          FROM candidate_employer_blocks b
          JOIN tenants t ON t.id = b.tenant_id
          LEFT JOIN employers e ON e.tenant_id = b.tenant_id
         WHERE b.candidate_id = :user_id
         ORDER BY b.created_at
    """,
    # What they typed as "Other" in the job and education pickers, and what
    # staff did with it (BP-38).
    "taxonomy_submissions": """
        SELECT 'job' AS catalogue, level, raw_text AS text, status, created_at
          FROM other_submissions WHERE user_id = :user_id
        UNION ALL
        SELECT 'education' AS catalogue, level, raw_text AS text, status, created_at
          FROM education_other_submissions WHERE user_id = :user_id
         ORDER BY created_at
    """,
    "questionnaire": """
        SELECT bank_version, answers, submitted_at
          FROM questionnaire_responses WHERE user_id = :user_id
         ORDER BY submitted_at
    """,
    "streaks": """
        SELECT current_streak, longest_streak, last_active_on, first_active_on
          FROM user_streaks WHERE user_id = :user_id
    """,
    # The calendar: dates only, the last year of them.
    "streak_days": """
        SELECT activity_on FROM streak_activity_days WHERE user_id = :user_id
         ORDER BY activity_on
    """,
    # That they have a photo and when they set it (2026-10-09). The image
    # itself is theirs to download from `GET /profile/photo`; the archive is
    # their records, not a copy of their face.
    "photo": """
        SELECT mime, width, height, updated_at FROM user_photos WHERE user_id = :user_id
    """,
    # The college is named because the student chose it. The consent version
    # is included because it is the wording they agreed to, and a person
    # asking what they consented to deserves the answer.
    "colleges": """
        SELECT c.name AS college, sc.scope, sc.granted_via, sc.consent_version,
               sc.granted_at, sc.revoked_at
          FROM student_consents sc JOIN colleges c ON c.tenant_id = sc.tenant_id
         WHERE sc.candidate_id = :user_id
         ORDER BY sc.granted_at
    """,
    "notifications": """
        SELECT channel, template_code, category, state, skip_reason, created_at
          FROM notifications WHERE user_id = :user_id
         ORDER BY created_at
    """,
    "requests": """
        SELECT id, type, state, due_at, completed_at, created_at
          FROM dsr_requests WHERE user_id = :user_id
         ORDER BY created_at
    """,
}


async def export_section(
    session: AsyncSession, *, section: str, user_id: uuid.UUID
) -> list[dict[str, Any]]:
    """One section of an export, as JSON-ready rows."""
    rows = await session.execute(text(_EXPORT_QUERIES[section]), {"user_id": user_id})
    return [dict(m) for m in rows.mappings().all()]
