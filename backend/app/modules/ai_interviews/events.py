"""ai_interviews - domain events, emitted through the transactional outbox.

**None of these is routed to anything that scores or raises an integrity
signal**, and a test holds that. Payloads carry ids only.
"""

from __future__ import annotations

from typing import Final

MODULE: Final = "ai_interviews"

INVITED: Final = f"{MODULE}.invited"
#: A day before the invitation runs out.
REMINDED: Final = f"{MODULE}.reminded"
#: `ended` says how: EMPLOYER, JOB_CLOSED.
CANCELLED: Final = f"{MODULE}.cancelled"
EXPIRED: Final = f"{MODULE}.expired"
DECLINED: Final = f"{MODULE}.declined"
#: `answered` is how many of the six were recorded, as text.
SUBMITTED: Final = f"{MODULE}.submitted"
#: A submitted interview whose feedback has still not been written, found by the
#: hourly sweep.
FEEDBACK_DUE: Final = f"{MODULE}.feedback_due"
FEEDBACK_READY: Final = f"{MODULE}.feedback_ready"
