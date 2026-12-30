"""A suggestion typed under "Others" on any job or study, not only the one the
profile's single answers show (2026-12-29).

Counting, approving, merging and correcting now also cover `career.records`.
Only four functions are replaced. Who may do it (`taxonomy_is_admin`) stays as
0037 left it, and so does every other rule: a newer choice is never overwritten.
In a list, an entry is corrected only under the parent the text was typed below.
"""

from alembic import op

revision = "0062_others_in_every_entry"
down_revision = "0061_merge_onboarding_interviews"
branch_labels = None
depends_on = None

# One entry with the option in place of the typed text, or NULL when it does
# not say it any more. For the functions below only: nobody may call them.
JOB_ENTRY = """
    CREATE OR REPLACE FUNCTION taxonomy_entry_answered(d jsonb,p_level text,p_text text,p_option uuid,p_chain jsonb)
    RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
    DECLARE key text; option_name text; category uuid; dept uuid;
    BEGIN
      key:=CASE p_level WHEN 'industry' THEN 'industry' WHEN 'department' THEN 'department'
        WHEN 'category' THEN 'role_category' WHEN 'role' THEN 'job_role' END;
      IF d->>key IS DISTINCT FROM p_text OR NULLIF(d->>(key||'_id'),'') IS NOT NULL
        OR (p_level IN ('category','role') AND p_chain ? 'department_id'
          AND d->>'department_id' IS DISTINCT FROM p_chain->>'department_id')
        OR (p_level='role' AND p_chain ? 'category_id'
          AND d->>'role_category_id' IS DISTINCT FROM p_chain->>'category_id') THEN RETURN NULL; END IF;
      CASE p_level
        WHEN 'industry' THEN SELECT name INTO option_name FROM industries WHERE id=p_option;
        WHEN 'department' THEN SELECT name INTO option_name FROM departments WHERE id=p_option;
        WHEN 'category' THEN SELECT name,department_id INTO option_name,dept FROM role_categories WHERE id=p_option;
        WHEN 'role' THEN SELECT r.name,r.category_id,c.department_id INTO option_name,category,dept
          FROM job_roles r JOIN role_categories c ON c.id=r.category_id WHERE r.id=p_option;
      END CASE;
      d:=d||jsonb_build_object(key,option_name,key||'_id',p_option::text);
      d:=jsonb_set(d,'{taxonomy_others}',coalesce(d->'taxonomy_others','{}')-key);
      IF category IS NOT NULL THEN
        d:=d||jsonb_build_object('role_category_id',category::text,'role_category',(SELECT name FROM role_categories WHERE id=category));
        d:=jsonb_set(d,'{taxonomy_others}',(d->'taxonomy_others')-'role_category');
      END IF;
      IF dept IS NOT NULL THEN
        d:=d||jsonb_build_object('department_id',dept::text,'department',(SELECT name FROM departments WHERE id=dept));
        d:=jsonb_set(d,'{taxonomy_others}',(d->'taxonomy_others')-'department');
      END IF;
      RETURN d;
    END $$;
"""

STUDY_ENTRY = """
    CREATE OR REPLACE FUNCTION education_entry_answered(d jsonb,p_level text,p_text text,p_option uuid,
      p_course uuid,p_qualification uuid,p_chain jsonb)
    RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
    DECLARE key text; option_name text;
    BEGIN
      key:=CASE p_level WHEN 'qualification' THEN 'highest_qualification' ELSE p_level END;
      IF d->>key IS DISTINCT FROM p_text OR NULLIF(d->>(key||'_id'),'') IS NOT NULL
        OR (p_chain ? 'qualification_id' AND d->>'highest_qualification_id' IS DISTINCT FROM p_chain->>'qualification_id')
        OR (p_chain ? 'course_id' AND d->>'course_id' IS DISTINCT FROM p_chain->>'course_id') THEN RETURN NULL; END IF;
      CASE p_level
        WHEN 'qualification' THEN SELECT name INTO option_name FROM qualifications WHERE id=p_option;
        WHEN 'course' THEN SELECT name INTO option_name FROM education_courses WHERE id=p_option;
        WHEN 'specialization' THEN SELECT name INTO option_name FROM specializations WHERE id=p_option;
      END CASE;
      d:=d||jsonb_build_object(key,option_name,key||'_id',p_option::text);
      d:=jsonb_set(d,'{education_others}',coalesce(d->'education_others','{}')-key);
      IF p_course IS NOT NULL THEN
        d:=d||jsonb_build_object('course_id',p_course::text,'course',(SELECT name FROM education_courses WHERE id=p_course));
        d:=jsonb_set(d,'{education_others}',(d->'education_others')-'course');
      END IF;
      IF p_qualification IS NOT NULL THEN
        d:=d||jsonb_build_object('highest_qualification_id',p_qualification::text,'highest_qualification',(SELECT name FROM qualifications WHERE id=p_qualification));
        d:=jsonb_set(d,'{education_others}',(d->'education_others')-'highest_qualification');
      END IF;
      RETURN d;
    END $$;
"""

TAXONOMY_USAGE = """
    CREATE OR REPLACE FUNCTION taxonomy_usage(p_level text, p_id uuid) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
      SELECT count(*) FROM candidate_profiles, LATERAL (SELECT CASE p_level WHEN 'industry' THEN 'industry_id' WHEN 'department' THEN 'department_id'
        WHEN 'category' THEN 'role_category_id' WHEN 'role' THEN 'job_role_id' END AS key) k
      WHERE career->'details'->>k.key = p_id::text OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(career#>'{records,jobs}')='array'
          THEN career#>'{records,jobs}' ELSE '[]' END) r WHERE r->>k.key = p_id::text)
    $$;
"""

EDUCATION_USAGE = """
    CREATE OR REPLACE FUNCTION education_usage(p_level text, p_id uuid) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
      SELECT count(*) FROM candidate_profiles, LATERAL (SELECT CASE p_level WHEN 'qualification' THEN 'highest_qualification_id'
        WHEN 'course' THEN 'course_id' WHEN 'specialization' THEN 'specialization_id' END AS key) k
      WHERE career->'details'->>k.key = p_id::text OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(career#>'{records,education}')='array'
          THEN career#>'{records,education}' ELSE '[]' END) r WHERE r->>k.key = p_id::text)
    $$;
"""

TAXONOMY_RESOLVE = """
    CREATE OR REPLACE FUNCTION taxonomy_resolve(p_submission uuid,p_option uuid,p_actor uuid,p_action text)
    RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
    DECLARE s other_submissions%ROWTYPE; entry other_submissions%ROWTYPE;
      option_name text; d jsonb; answered jsonb; rows jsonb; hit boolean;
      affected integer:=0; chain jsonb; child other_submissions%ROWTYPE;
    BEGIN
      IF p_actor IS DISTINCT FROM NULLIF(current_setting('app.taxonomy_actor',true),'')::uuid
        OR NOT taxonomy_is_admin(p_actor) OR p_action NOT IN ('approve','merge','reject') THEN
        RAISE EXCEPTION 'taxonomy permission denied' USING ERRCODE='42501';
      END IF;
      SELECT * INTO s FROM other_submissions WHERE id=p_submission FOR UPDATE;
      IF NOT FOUND OR s.status <> 'pending' THEN RAISE EXCEPTION 'submission changed' USING ERRCODE='40001'; END IF;
      IF p_action <> 'reject' THEN
        CASE s.level
          WHEN 'industry' THEN SELECT name INTO option_name FROM industries WHERE id=p_option AND is_visible AND deleted_at IS NULL;
          WHEN 'department' THEN SELECT name INTO option_name FROM departments WHERE id=p_option AND is_visible AND deleted_at IS NULL;
          WHEN 'category' THEN SELECT name INTO option_name FROM role_categories WHERE id=p_option AND is_visible AND deleted_at IS NULL;
          WHEN 'role' THEN SELECT name INTO option_name FROM job_roles WHERE id=p_option AND is_visible AND deleted_at IS NULL;
        END CASE;
        IF option_name IS NULL THEN RAISE EXCEPTION 'invalid taxonomy target'; END IF;
      END IF;
      FOR entry IN SELECT * FROM other_submissions WHERE level=s.level AND context_key=s.context_key
        AND normalized_text=s.normalized_text AND status='pending' ORDER BY id FOR UPDATE LOOP
        UPDATE other_submissions SET status=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'merge' THEN 'merged' ELSE 'rejected' END,
          resolved_option_id=p_option,resolved_by=p_actor,resolved_at=now(),updated_at=now(),version=version+1 WHERE id=entry.id;
        IF p_action <> 'reject' THEN
          -- The profile's answer, and every job that says the same under the same parent.
          SELECT career INTO d FROM candidate_profiles WHERE user_id=entry.user_id FOR UPDATE;
          answered:=taxonomy_entry_answered(d->'details',s.level,entry.raw_text,p_option,NULL);
          SELECT jsonb_agg(coalesce(taxonomy_entry_answered(j,s.level,entry.raw_text,p_option,entry.parent_chain),j) ORDER BY n),
            coalesce(bool_or(taxonomy_entry_answered(j,s.level,entry.raw_text,p_option,entry.parent_chain) IS NOT NULL),false)
            INTO rows,hit FROM jsonb_array_elements(CASE WHEN jsonb_typeof(d#>'{records,jobs}')='array'
              THEN d#>'{records,jobs}' ELSE '[]' END) WITH ORDINALITY t(j,n);
          IF answered IS NOT NULL OR hit THEN
            IF answered IS NOT NULL THEN d:=jsonb_set(d,'{details}',answered); END IF;
            IF hit THEN d:=jsonb_set(d,'{records,jobs}',rows); END IF;
            UPDATE candidate_profiles SET career=d,updated_at=now() WHERE user_id=entry.user_id;
            -- Children of an Others answer can subsequently be approved under this new parent.
            FOR child IN SELECT * FROM other_submissions WHERE user_id=entry.user_id AND status='pending'
              AND parent_chain->>(s.level||'_text')=entry.normalized_text FOR UPDATE LOOP
              chain:=(child.parent_chain-(s.level||'_text'))||jsonb_build_object(s.level||'_id',p_option::text);
              UPDATE other_submissions SET parent_chain=chain,
                context_key=encode(sha256(convert_to(chain::text,'UTF8')),'hex'),
                parent_id=CASE WHEN (s.level='department' AND child.level='category') OR (s.level='category' AND child.level='role')
                  THEN p_option ELSE child.parent_id END,updated_at=now(),version=version+1 WHERE id=child.id;
            END LOOP;
          END IF;
        END IF;
        affected:=affected+1;
      END LOOP;
      RETURN affected;
    END $$;
"""

EDUCATION_RESOLVE = """
    CREATE OR REPLACE FUNCTION education_resolve(p_submission uuid,p_option uuid,p_actor uuid,p_action text,p_parent uuid)
    RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
    DECLARE s education_other_submissions%ROWTYPE; entry education_other_submissions%ROWTYPE;
      child education_other_submissions%ROWTYPE; option_name text; answered jsonb; rows jsonb; hit boolean;
      selected_course uuid; selected_qualification uuid; d jsonb; affected integer:=0; chain jsonb;
    BEGIN
      IF p_actor IS DISTINCT FROM NULLIF(current_setting('app.taxonomy_actor',true),'')::uuid
        OR NOT taxonomy_is_admin(p_actor) OR p_action NOT IN ('approve','merge','reject') THEN
        RAISE EXCEPTION 'education permission denied' USING ERRCODE='42501';
      END IF;
      SELECT * INTO s FROM education_other_submissions WHERE id=p_submission FOR UPDATE;
      IF NOT FOUND OR s.status<>'pending' THEN RAISE EXCEPTION 'submission changed' USING ERRCODE='40001'; END IF;
      IF p_action<>'reject' THEN
        CASE s.level
          WHEN 'qualification' THEN SELECT name INTO option_name FROM qualifications WHERE id=p_option AND is_visible AND deleted_at IS NULL;
          WHEN 'course' THEN SELECT c.name,c.qualification_id INTO option_name,selected_qualification FROM education_courses c JOIN qualifications q ON q.id=c.qualification_id WHERE c.id=p_option AND c.is_visible AND c.deleted_at IS NULL AND q.is_visible AND q.deleted_at IS NULL;
          WHEN 'specialization' THEN
            SELECT sp.name,c.id,c.qualification_id INTO option_name,selected_course,selected_qualification FROM specializations sp
              JOIN course_specializations l ON l.specialization_id=sp.id JOIN education_courses c ON c.id=l.course_id JOIN qualifications q ON q.id=c.qualification_id
              WHERE sp.id=p_option AND l.course_id=p_parent AND sp.is_visible AND sp.deleted_at IS NULL AND l.is_visible AND l.deleted_at IS NULL
                AND c.is_visible AND c.deleted_at IS NULL AND q.is_visible AND q.deleted_at IS NULL;
        END CASE;
        IF option_name IS NULL THEN RAISE EXCEPTION 'invalid education target'; END IF;
      END IF;
      FOR entry IN SELECT * FROM education_other_submissions WHERE level=s.level AND context_key=s.context_key AND normalized_text=s.normalized_text AND status='pending' ORDER BY id FOR UPDATE LOOP
        UPDATE education_other_submissions SET status=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'merge' THEN 'merged' ELSE 'rejected' END,
          resolved_option_id=p_option,resolved_by=p_actor,resolved_at=now(),updated_at=now(),version=version+1 WHERE id=entry.id;
        IF p_action<>'reject' THEN
          SELECT career INTO d FROM candidate_profiles WHERE user_id=entry.user_id FOR UPDATE;
          answered:=education_entry_answered(d->'details',s.level,entry.raw_text,p_option,selected_course,selected_qualification,entry.parent_chain);
          SELECT jsonb_agg(coalesce(education_entry_answered(j,s.level,entry.raw_text,p_option,selected_course,selected_qualification,entry.parent_chain),j) ORDER BY n),
            coalesce(bool_or(education_entry_answered(j,s.level,entry.raw_text,p_option,selected_course,selected_qualification,entry.parent_chain) IS NOT NULL),false)
            INTO rows,hit FROM jsonb_array_elements(CASE WHEN jsonb_typeof(d#>'{records,education}')='array'
              THEN d#>'{records,education}' ELSE '[]' END) WITH ORDINALITY t(j,n);
          IF answered IS NOT NULL OR hit THEN
            IF answered IS NOT NULL THEN d:=jsonb_set(d,'{details}',answered); END IF;
            IF hit THEN d:=jsonb_set(d,'{records,education}',rows); END IF;
            UPDATE candidate_profiles SET career=d,updated_at=now() WHERE user_id=entry.user_id;
            FOR child IN SELECT * FROM education_other_submissions WHERE user_id=entry.user_id AND status='pending' AND parent_chain->>(s.level||'_text')=entry.normalized_text FOR UPDATE LOOP
              chain:=(child.parent_chain-(s.level||'_text'))||jsonb_build_object(s.level||'_id',p_option::text);
              IF selected_qualification IS NOT NULL THEN chain:=(chain-'qualification_text')||jsonb_build_object('qualification_id',selected_qualification::text); END IF;
              UPDATE education_other_submissions SET parent_chain=chain,context_key=encode(sha256(convert_to(chain::text,'UTF8')),'hex'),
                parent_id=CASE WHEN (s.level='qualification' AND child.level='course') OR (s.level='course' AND child.level='specialization') THEN p_option ELSE child.parent_id END,
                updated_at=now(),version=version+1 WHERE id=child.id;
            END LOOP;
          END IF;
        END IF;
        affected:=affected+1;
      END LOOP;
      RETURN affected;
    END $$;
"""


def upgrade() -> None:
    for statement in (JOB_ENTRY, STUDY_ENTRY, TAXONOMY_USAGE, EDUCATION_USAGE, TAXONOMY_RESOLVE, EDUCATION_RESOLVE):
        op.execute(statement)
    # Replacing a function keeps its grants. The two new ones are for these alone.
    op.execute("REVOKE ALL ON FUNCTION taxonomy_entry_answered(jsonb,text,text,uuid,jsonb) FROM PUBLIC")
    op.execute("REVOKE ALL ON FUNCTION education_entry_answered(jsonb,text,text,uuid,uuid,uuid,jsonb) FROM PUBLIC")


def downgrade() -> None:
    # The older functions read less of the same document; nothing stored changed shape.
    pass
