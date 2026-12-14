"""support - HTTP layer: the candidate's side.

Routes only. Staff routes live in the admin console's router.

**Not behind `require_active_subscription`**, deliberately: a person who
cannot pay, or whose payment failed, is exactly who needs to reach us.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, status

from app.core.deps import CANDIDATE, CurrentUser, DbSession, require_role
from app.modules.support import service
from app.modules.support.schemas import (
    PostMessageRequest,
    StartThreadRequest,
    SupportThreadDetail,
    SupportThreadsResponse,
)

router = APIRouter()

CandidateOnly = Depends(require_role(CANDIDATE))


@router.get(
    "/threads",
    response_model=SupportThreadsResponse,
    dependencies=[CandidateOnly],
    summary="The candidate's conversations with support, newest activity first",
)
async def my_threads(user: CurrentUser, session: DbSession) -> SupportThreadsResponse:
    return await service.my_threads(session, user_id=user.user_id)


@router.post(
    "/threads",
    response_model=SupportThreadDetail,
    status_code=status.HTTP_201_CREATED,
    dependencies=[CandidateOnly],
    summary="Write to support: a new conversation with its first message",
)
async def start_thread(
    body: StartThreadRequest, user: CurrentUser, session: DbSession
) -> SupportThreadDetail:
    return await service.start_thread(
        session, user_id=user.user_id, topic=body.topic, subject=body.subject, body=body.body
    )


@router.get(
    "/threads/{thread_id}",
    response_model=SupportThreadDetail,
    dependencies=[CandidateOnly],
    summary="One conversation, every message; marks it read",
)
async def open_thread(
    thread_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> SupportThreadDetail:
    return await service.open_my_thread(session, user_id=user.user_id, thread_id=thread_id)


@router.post(
    "/threads/{thread_id}/messages",
    response_model=SupportThreadDetail,
    status_code=status.HTTP_201_CREATED,
    dependencies=[CandidateOnly],
    summary="Reply in a conversation (reopens a closed one)",
)
async def post_message(
    thread_id: uuid.UUID, body: PostMessageRequest, user: CurrentUser, session: DbSession
) -> SupportThreadDetail:
    return await service.post_my_message(
        session, user_id=user.user_id, thread_id=thread_id, body=body.body
    )


@router.post(
    "/threads/{thread_id}/close",
    response_model=SupportThreadDetail,
    dependencies=[CandidateOnly],
    summary="Mark your own ticket solved (writing again reopens it)",
)
async def close_thread(
    thread_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> SupportThreadDetail:
    return await service.close_my_thread(session, user_id=user.user_id, thread_id=thread_id)
