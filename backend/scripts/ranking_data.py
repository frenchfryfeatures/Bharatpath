"""Operator-only aggregate report and de-identified, time-ordered LambdaRank data."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys

from sqlalchemy import text

from app.core.db import get_admin_session_factory

# Attribute an action once, to the last visible result before that action.
# A batch matures as a unit. A page with only one visible item isn't a ranking pair.
DATA = """
WITH impressions AS (
 SELECT id, batch_id, external, surface, position, features, seen_at, opened_at,
        candidate_id, listing_id,feedback,
        lead(seen_at) OVER (PARTITION BY candidate_id,listing_id ORDER BY seen_at,id) AS following,
        max(seen_at) OVER (PARTITION BY batch_id) AS batch_at
 FROM job_exposures WHERE seen_at IS NOT NULL AND created_at>=now()-interval '90 days'
), mature AS (
 SELECT *, least(following,seen_at+interval '7 days') AS cutoff FROM impressions
 WHERE batch_at < now()-interval '7 days' AND NOT external
)
SELECT dense_rank() OVER (ORDER BY batch_at,batch_id) AS group_id,
       (batch_at AT TIME ZONE 'UTC')::date AS day, surface, position, features,
       CASE WHEN feedback IN ('dismiss','hide_company') THEN 0
            WHEN outcome.grade IS NOT NULL THEN outcome.grade
            WHEN EXISTS (SELECT 1 FROM saved_jobs s WHERE s.candidate_id=m.candidate_id
                AND s.job_id=m.listing_id AND s.created_at>=seen_at AND s.created_at<cutoff)
                THEN 2
            WHEN opened_at<seen_at+interval '7 days' THEN 1 ELSE 0 END AS label
 FROM mature m
 LEFT JOIN LATERAL (
   SELECT max(CASE e.to_stage WHEN 'HIRED' THEN 6 WHEN 'INTERVIEW' THEN 5
                            WHEN 'SHORTLISTED' THEN 4 ELSE 3 END) AS grade
   FROM applications a LEFT JOIN application_events e ON a.id=e.application_id
      AND e.occurred_at<m.seen_at+interval '7 days'
   WHERE a.candidate_id=m.candidate_id AND a.job_id=m.listing_id
      AND a.created_at>=m.seen_at AND a.created_at<m.cutoff
 ) outcome ON true
 ORDER BY batch_at,batch_id,position
"""
REPORT = """
 SELECT surface,version,external,count(*) AS delivered,count(seen_at) AS impressions,
 count(opened_at) AS opens,count(feedback) AS negatives,
 count(DISTINCT candidate_id) FILTER (WHERE seen_at IS NOT NULL) AS viewers
 FROM job_exposures WHERE listing_id IS NOT NULL AND created_at>=now()-interval '30 days'
 GROUP BY surface,version,external ORDER BY surface,version,external
"""


OUTCOMES = (
    """
SELECT surface,count(*) AS mature_impressions,
 count(*) FILTER(WHERE label>=3) AS applications,
 count(*) FILTER(WHERE label>=4) AS shortlist_or_later,
 count(*) FILTER(WHERE label>=5) AS interview_or_hire,
 count(*) FILTER(WHERE label=6) AS hires
FROM ("""
    + DATA
    + """) sample GROUP BY surface ORDER BY surface"""
)


async def run(export: bool, outcomes: bool = False) -> None:
    async with get_admin_session_factory()() as db:
        await db.execute(text("SET TRANSACTION READ ONLY"))
        result = await db.stream(text(DATA if export else OUTCOMES if outcomes else REPORT))
        async for row in result.mappings():
            print(json.dumps(dict(row), default=str), file=sys.stdout)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--outcomes", action="store_true", help="Summarize mature native labels")
    options.add_argument(
        "--export", action="store_true", help="Emit mature native impressions as JSONL"
    )
    args = parser.parse_args()
    asyncio.run(run(args.export, args.outcomes))
