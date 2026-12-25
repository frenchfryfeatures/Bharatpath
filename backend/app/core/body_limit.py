"""How much of a request the API will take in.

Starlette reads a whole body into memory before a route sees it, for some
routes before anybody has signed in. With no ceiling, a few large posts from a
stranger were enough to exhaust the host.

FastAPI has a `max_body_size` of its own (0.168). It is not used because it
answers in plain text from outside the CORS middleware, which a browser
reports as "network error" instead of "too large".
"""

from __future__ import annotations

from starlette.datastructures import Headers
from starlette.requests import Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import AppError, app_error_handler


class RequestTooLargeError(AppError):
    status_code = 413
    code = "request_too_large"
    title = "That is too large to send"


class BodyLimitMiddleware:
    """Refuses an oversized body before it is read, or as soon as it shows."""

    def __init__(self, app: ASGIApp, *, max_bytes: int, max_upload_bytes: int) -> None:
        self._app = app
        self._max_bytes = max_bytes
        self._max_upload_bytes = max_upload_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        is_upload = headers.get("content-type", "").lower().startswith("multipart/form-data")
        limit = self._max_upload_bytes if is_upload else self._max_bytes
        declared = headers.get("content-length", "")
        too_large = declared.isdigit() and int(declared) > limit
        answered = False

        if not too_large:
            received = 0

            async def counted() -> Message:
                """A chunked body declares no size, so it is counted instead."""
                nonlocal received, too_large
                message = await receive()
                received += len(message.get("body", b""))
                if received > limit:
                    too_large = True
                    raise RequestTooLargeError()
                return message

            async def unless_refused(message: Message) -> None:
                """Drops whatever the route made of a body cut off half way."""
                nonlocal answered
                if too_large and not answered:
                    return
                answered = True
                await send(message)

            try:
                await self._app(scope, counted, unless_refused)
            except RequestTooLargeError:
                if answered:
                    raise

        if too_large and not answered:
            response = await app_error_handler(Request(scope), RequestTooLargeError())
            await response(scope, receive, send)
