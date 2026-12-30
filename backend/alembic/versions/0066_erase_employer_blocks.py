"""An erasure takes the companies a student blocked, and their invitations (2026-12-30).

0065 made `candidate_employer_blocks` and left `erase_candidate` alone. The
table's `ON DELETE CASCADE` never ran for it, because an erasure empties the
`users` row and keeps it, so the blocks outlived the person.

`erase_candidate` is replaced: 0056's, plus the blocks. Blocks already left
behind by an erasure go here.

**Nobody an employer had ever invited could be erased.** The cascade has deleted
`employer_shortlists` since 0010, and 0010's own trigger refuses the delete of any
row that is not SAVED, for every writer. The files and the sign-in went, then the
cascade was refused, on every retry. Deletes now have a trigger of their own, which
lets the erasure through and nobody else: the function names the person it is erasing
in `app.erasing`, and that counts only inside a function the app role does not own,
so the app cannot open the door by naming somebody itself. Nor through the delete of
a job, whose cascade runs as the owner too: that one arrives a trigger deeper.
"""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0066_erase_employer_blocks"
down_revision = "0065_candidate_employer_blocks"
branch_labels = None
depends_on = None

_ANCHOR = "          DELETE FROM other_submissions WHERE user_id = p_user_id;\n"
_BLOCKS_DELETE = """          DELETE FROM candidate_employer_blocks WHERE candidate_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT;
          m := m || jsonb_build_object('candidate_employer_blocks', n);
"""

_INVITATIONS = "          DELETE FROM employer_shortlists WHERE candidate_id = p_user_id;\n"
_INVITATIONS_DELETE = (
    "          PERFORM set_config('app.erasing', p_user_id::text, true);\n" + _INVITATIONS
)
_GUARD_DELETE = """
    CREATE OR REPLACE FUNCTION guard_shortlist_delete()
    RETURNS TRIGGER
    SET search_path = public, pg_temp
    AS $$
    BEGIN
      IF OLD.status <> 'SAVED' AND NOT (
           current_user <> 'bharatpath_app'
           AND pg_trigger_depth() = 1
           AND current_setting('app.erasing', true) IS NOT DISTINCT FROM OLD.candidate_id::text
         ) THEN
        RAISE EXCEPTION 'SHORTLIST_GUARD: an invitation is cancelled, never deleted'
          USING ERRCODE = 'check_violation';
      END IF;
      RETURN OLD;
    END;
    $$ LANGUAGE plpgsql;
"""


def _guard(events: str) -> None:
    op.execute("DROP TRIGGER IF EXISTS trg_guard_shortlist_write ON employer_shortlists")
    op.execute(
        f"CREATE TRIGGER trg_guard_shortlist_write BEFORE {events} ON employer_shortlists "
        "FOR EACH ROW EXECUTE FUNCTION guard_shortlist_write()"
    )


def _previous_erase() -> str:
    path = Path(__file__).with_name("0056_merge_referrals_interviews.py")
    spec = importlib.util.spec_from_file_location("_bp_0056_merge", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    interviews = module._interviews()
    invites = interviews._load("0052_referrals")
    source: str = invites.erase_with_referrals(interviews.erase_with_ai_interviews())
    return source


def erase_with_employer_blocks() -> str:
    """The whole function. The next table that holds a person's data builds on this one."""
    previous = _previous_erase()
    assert previous.count(_ANCHOR) == 1
    assert previous.count(_INVITATIONS) == 1
    return previous.replace(_ANCHOR, _BLOCKS_DELETE + _ANCHOR).replace(
        _INVITATIONS, _INVITATIONS_DELETE
    )


def upgrade() -> None:
    op.execute(_GUARD_DELETE)
    op.execute("DROP TRIGGER IF EXISTS trg_guard_shortlist_delete ON employer_shortlists")
    op.execute(
        "CREATE TRIGGER trg_guard_shortlist_delete BEFORE DELETE ON employer_shortlists "
        "FOR EACH ROW EXECUTE FUNCTION guard_shortlist_delete()"
    )
    _guard("INSERT OR UPDATE")
    op.execute(erase_with_employer_blocks())
    op.execute("""
        DELETE FROM candidate_employer_blocks b USING users u
         WHERE u.id = b.candidate_id AND u.status = 'DELETED'
    """)


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS trg_guard_shortlist_delete ON employer_shortlists")
    op.execute("DROP FUNCTION IF EXISTS guard_shortlist_delete()")
    _guard("INSERT OR UPDATE OR DELETE")
    op.execute(_previous_erase())
