"""Backfill missing profile fields from submitted answers. Preserve historical reports."""

from alembic import op

revision = "0040_consolidate_preferences"
down_revision = "0039_resume_checkpoints"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Use an insert/upsert so a response predating profile creation is not lost.
    # Existing choices win, including false. Only replace blank onboarding
    # defaults when a later submission supplies the missing detail.
    op.execute("""
    WITH submitted AS (
      SELECT user_id, updated_at, answers AS a FROM questionnaire_responses
      WHERE submitted_at IS NOT NULL
    ), source AS (
      SELECT user_id, updated_at, jsonb_build_object(
        'details', jsonb_strip_nulls(jsonb_build_object(
          'notice_period', CASE WHEN a->>'NOTICE_PERIOD' IN
            ('IMMEDIATE','WITHIN_15_DAYS','WITHIN_30_DAYS','WITHIN_60_DAYS','WITHIN_90_DAYS','NOT_WORKING')
            THEN replace(a->>'NOTICE_PERIOD','WITHIN_','') END,
          'preferred_locations', a->'PREFERRED_LOCATIONS')),
        'preferences', jsonb_strip_nulls(jsonb_build_object(
          'work_modes',a->'WORK_ARRANGEMENT','job_types',a->'EMPLOYMENT_TYPE',
          'shifts',a->'SHIFT_WILLINGNESS','travel',a->'WILLING_TO_TRAVEL',
          'relocation',a->'RELOCATION','open_to_relocation',(a->>'RELOCATION' = 'YES'))),
        'work_profile', jsonb_strip_nulls(jsonb_build_object(
          'languages_spoken', (SELECT jsonb_agg(initcap(lang)) FROM jsonb_array_elements_text(a->'LANGUAGES_SPOKEN') lang),
          'languages_written', (SELECT jsonb_agg(initcap(lang)) FROM jsonb_array_elements_text(a->'LANGUAGES_WRITTEN') lang),
          'team_size_managed',a->'TEAM_SIZE_MANAGED'))
      ) AS imported FROM submitted
    )
    INSERT INTO candidate_profiles AS p (user_id,career,updated_at)
    SELECT user_id, imported, updated_at FROM source
    WHERE imported <> '{"details":{},"preferences":{},"work_profile":{}}'::jsonb
    ON CONFLICT (user_id) DO UPDATE SET career=p.career || jsonb_build_object(
      'details', (excluded.career->'details') || CASE WHEN excluded.updated_at > p.updated_at
        THEN coalesce(p.career->'details','{}'::jsonb)
          - CASE WHEN p.career#>>'{details,notice_period}' = '' AND excluded.career->'details' ? 'notice_period'
              THEN 'notice_period' ELSE '' END
          - CASE WHEN p.career#>'{details,preferred_locations}' = '[]'::jsonb AND excluded.career->'details' ? 'preferred_locations'
              THEN 'preferred_locations' ELSE '' END
        ELSE coalesce(p.career->'details','{}'::jsonb) END,
      'preferences', (CASE WHEN (p.career->'preferences') ?| array['open_to_relocation','relocation']
        THEN (excluded.career->'preferences') - 'relocation' - 'open_to_relocation'
        ELSE excluded.career->'preferences' END) || coalesce(p.career->'preferences','{}'::jsonb),
      'work_profile', (excluded.career->'work_profile') || coalesce(p.career->'work_profile','{}'::jsonb)
    ), updated_at=now()
    """)


def downgrade() -> None:
    # Do not erase choices a candidate may have edited since the backfill.
    pass
