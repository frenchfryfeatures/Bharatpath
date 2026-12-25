"""Re-check open HIDDEN_TEXT signals with the current detector (2026-11-26).

Detector revision 1 read white text on a dark or coloured template band (a
name in a purple header, say) as hidden, raised HIDDEN_TEXT at HIGH, and so
took honest candidates out of employer search and stopped them applying.
Revision 2 (`resume/hidden_text.py`) counts near-white text over darker
paint as visible.

This script reads each OPEN HIDDEN_TEXT signal's original file from S3, runs
the current detector over it, and compares the hidden text it finds with the
rule's threshold:

* **below the threshold** -> a false positive of revision 1: listed as
  CLEAR, and with `--apply` the signal is CLEARED through
  `integrity.service.resolve_signal` (audited, with a note) by the staff
  member named in `--reviewer-email`;
* **still at or above it** -> left OPEN for a person to review;
* **file missing or unreadable** -> left OPEN.

Nothing else changes: no score, no resume version, no other signal. A
candidate with another open HIGH signal stays hidden; the report says so.

    python scripts/recheck_hidden_text.py                     # dry run: the list only
    python scripts/recheck_hidden_text.py --apply --reviewer-email admin@...

On a host: `docker compose -f docker-compose.prod.yml exec -T api python
scripts/recheck_hidden_text.py [...]`.
"""

from __future__ import annotations

import argparse
import asyncio
import io
import json
import sys
import uuid
from datetime import UTC, datetime
from typing import Any

import docx
import pypdf
from sqlalchemy import text

from app.core import storage
from app.core.db import dispose_engines, get_session_factory
from app.modules.integrity import service as integrity_service
from app.modules.resume.domain import DOCX
from app.modules.resume.hidden_text import (
    DETECTOR_REVISION,
    HiddenTextReport,
    find_hidden_runs,
    find_hidden_text,
)
from app.settings import get_settings

NOTE = (
    "Re-checked with hidden-text detector revision {revision}: the text flagged was "
    "visible on the page (light text on a coloured or dark template band). Cleared "
    "as a false positive of revision 1, not a judgement about this candidate."
)

_SIGNALS = """
    SELECT s.id AS signal_id, s.candidate_id, s.resume_version_id, s.created_at,
           s.evidence, f.s3_key, f.mime, u.email,
           (SELECT count(*) FROM integrity_signals o
             WHERE o.candidate_id = s.candidate_id AND o.id <> s.id
               AND o.severity = 'HIGH' AND o.state IN ('OPEN', 'CONFIRMED')) AS other_high
      FROM integrity_signals s
      JOIN users u ON u.id = s.candidate_id
      LEFT JOIN resume_versions v ON v.id = s.resume_version_id
      LEFT JOIN resume_files f ON f.id = v.resume_file_id
     WHERE s.rule_id = 'HIDDEN_TEXT' AND s.state = 'OPEN'
     ORDER BY s.created_at
"""

_REVIEWER = """
    SELECT u.id, m.role
      FROM users u
      JOIN memberships m ON m.user_id = u.id AND m.status = 'ACTIVE'
      JOIN tenants t ON t.id = m.tenant_id AND t.type = 'PLATFORM'
     WHERE lower(u.email) = lower(:email)
       AND m.role IN ('PLATFORM_ADMIN', 'INTEGRITY_REVIEWER')
     LIMIT 1
"""


def _report(content: bytes, mime: str) -> HiddenTextReport | None:
    """The current detector over the original bytes, as the parser runs it."""
    try:
        if mime == DOCX:
            return find_hidden_runs(docx.Document(io.BytesIO(content)))
        reader = pypdf.PdfReader(io.BytesIO(content))
        if reader.is_encrypted:
            return None
        return find_hidden_text(reader.pages)
    except Exception:  # an unreadable file is left for a person
        return None


def _masked(email: str | None) -> str:
    if not email or "@" not in email:
        return "-"
    name, domain = email.split("@", 1)
    return f"{name[:2]}***@{domain}"


async def main(apply: bool, reviewer_email: str | None, show_emails: bool) -> int:
    settings = get_settings()
    factory = get_session_factory()
    async with factory() as session, session.begin():
        await session.execute(text("SET TRANSACTION READ ONLY"))
        rows = list((await session.execute(text(_SIGNALS))).mappings())
        thresholds = await integrity_service.current_thresholds(session, as_of=datetime.now(UTC))
        reviewer = None
        if apply:
            if not reviewer_email:
                print("--apply needs --reviewer-email (a PLATFORM_ADMIN or INTEGRITY_REVIEWER)")
                return 2
            reviewer = (
                (await session.execute(text(_REVIEWER), {"email": reviewer_email}))
                .mappings()
                .first()
            )
            if reviewer is None:
                print("No active PLATFORM_ADMIN or INTEGRITY_REVIEWER has that email.")
                return 2

    minimum = thresholds.hidden_text_min_chars
    results: list[dict[str, Any]] = []
    for row in rows:
        before = (row["evidence"] or {}).get("hidden_chars")
        verdict, now_hidden, reasons = "KEEP (no file)", None, []
        if row["s3_key"]:
            try:
                content = await storage.read_whole_object(
                    bucket=settings.s3_bucket_resumes,
                    key=row["s3_key"],
                    max_bytes=settings.resume_max_upload_bytes,
                )
            except storage.ObjectTooLargeError:
                content = b""
            report = _report(content, row["mime"]) if content else None
            if report is None or not report.analysed:
                verdict = "KEEP (unreadable)"
            else:
                now_hidden = len(report.text.strip())
                reasons = list(report.reasons)
                verdict = "CLEAR" if now_hidden < minimum else "KEEP (still hidden)"
        results.append(
            {
                "signal_id": str(row["signal_id"]),
                "candidate_id": str(row["candidate_id"]),
                "email": row["email"] if show_emails else _masked(row["email"]),
                "flagged_at": row["created_at"].isoformat(),
                "hidden_chars_before": before,
                "hidden_chars_now": now_hidden,
                "reasons_now": reasons,
                "verdict": verdict,
                "stays_hidden_by_other_high_signal": bool(row["other_high"]),
            }
        )

    cleared = 0
    if apply and reviewer is not None:
        note = NOTE.format(revision=DETECTOR_REVISION)
        for result in results:
            if result["verdict"] != "CLEAR":
                continue
            async with factory() as session, session.begin():
                try:
                    await integrity_service.resolve_signal(
                        session,
                        signal_id=uuid.UUID(result["signal_id"]),
                        reviewer_id=reviewer["id"],
                        reviewer_role=reviewer["role"],
                        outcome="CLEARED",
                        note=note,
                    )
                    result["applied"] = "CLEARED"
                    cleared += 1
                except Exception as exc:  # resolved meanwhile, or gone
                    result["applied"] = f"skipped: {type(exc).__name__}"

    print(
        json.dumps(
            {
                "detector_revision": DETECTOR_REVISION,
                "threshold_chars": minimum,
                "open_hidden_text_signals": len(results),
                "would_clear": sum(1 for r in results if r["verdict"] == "CLEAR"),
                "cleared": cleared if apply else None,
                "mode": "apply" if apply else "dry-run",
                "signals": results,
            },
            indent=1,
            default=str,
        )
    )
    await dispose_engines()
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--apply", action="store_true", help="clear the false positives")
    parser.add_argument("--reviewer-email", help="the staff member the clearing is recorded as")
    parser.add_argument(
        "--show-emails", action="store_true", help="print whole emails instead of masked ones"
    )
    args = parser.parse_args()
    sys.exit(asyncio.run(main(args.apply, args.reviewer_email, args.show_emails)))
