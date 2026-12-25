"""Personal invitations, attribution and the append-only first payment ledger."""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0052_referrals"
down_revision = "0051_merge_employer_searches"
branch_labels = None
depends_on = None


def _erasure():
    path = Path(__file__).with_name("0047_course_engagement.py")
    spec = importlib.util.spec_from_file_location("_bp_0047_engagement", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.erase_with_course_engagement()


def _permissions(up):
    from app.core.staff_permissions import GRANTABLE

    keys = sorted(k for k in GRANTABLE if up or k != "referrals.configure")
    op.execute(
        "ALTER TABLE staff_role_permissions DROP CONSTRAINT ck_staff_role_permissions_grantable"
    )
    op.execute(
        "ALTER TABLE staff_role_permissions ADD CONSTRAINT ck_staff_role_permissions_grantable "
        "CHECK (permission IN (" + ",".join(repr(k) for k in keys) + "))"
    )


def upgrade():
    _permissions(True)
    op.execute("""CREATE TABLE IF NOT EXISTS personal_codes (
        user_id uuid PRIMARY KEY REFERENCES users(id), code varchar(12) NOT NULL UNIQUE
    )""")
    # Same 60 bits and readable alphabet as college.domain.code_from_bytes.
    # Run for roster imports and concurrent first sign-ins as well as ordinary signups.
    op.execute("""
        CREATE FUNCTION issue_personal_code(owner_id uuid) RETURNS void
        LANGUAGE plpgsql AS $$
        DECLARE bytes bytea;
        BEGIN
          LOOP
            bytes := gen_random_bytes(12);
            INSERT INTO personal_codes(user_id,code)
            SELECT owner_id, string_agg(substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ',
                                       (get_byte(bytes,i) & 31)+1,1),'' ORDER BY i)
            FROM generate_series(0,11) i ON CONFLICT (code) DO NOTHING;
            EXIT WHEN FOUND;
          END LOOP;
        END $$""")
    op.execute("""
        CREATE FUNCTION on_candidate_created() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM issue_personal_code(NEW.id);
          RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER candidate_personal_code AFTER INSERT ON users
        FOR EACH ROW WHEN (NEW.pool='CANDIDATE' AND NEW.status <> 'DELETED')
        EXECUTE FUNCTION on_candidate_created()""")
    # Keep the backfill server-side, without returning a result row per candidate.
    op.execute("""DO $$ BEGIN
        PERFORM issue_personal_code(id) FROM users
          WHERE pool='CANDIDATE' AND status <> 'DELETED'
          AND NOT EXISTS (SELECT 1 FROM personal_codes WHERE user_id=users.id);
    END $$""")
    op.execute("""CREATE TABLE IF NOT EXISTS referral_journeys (
        id uuid PRIMARY KEY, referrer_id uuid NOT NULL REFERENCES users(id),
        referred_id uuid UNIQUE REFERENCES users(id),
        clicked_at timestamptz, started_at timestamptz, registered_at timestamptz,
        utm_source varchar(128), utm_medium varchar(128), utm_campaign varchar(128),
        utm_content varchar(128), utm_term varchar(128),
        CONSTRAINT ck_referral_other_user CHECK (referrer_id <> referred_id),
        CONSTRAINT ck_referral_registration CHECK (
          (registered_at IS NULL) = (referred_id IS NULL)
          AND (registered_at IS NULL OR started_at IS NOT NULL))
    )""")
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_referral_history ON referral_journeys(referrer_id, registered_at, id)"
    )
    for column in ("clicked_at", "started_at", "registered_at"):
        op.create_index(
            f"ix_referral_journeys_{column}", "referral_journeys", [column], if_not_exists=True
        )
    op.execute("""CREATE TABLE IF NOT EXISTS referral_rewards (
        referred_id uuid PRIMARY KEY REFERENCES users(id),
        referrer_id uuid NOT NULL REFERENCES users(id),
        payment_id uuid NOT NULL UNIQUE REFERENCES payments(id),
        paid_at timestamptz NOT NULL, points integer NOT NULL,
        CONSTRAINT ck_referral_reward CHECK (referrer_id <> referred_id AND points BETWEEN 0 AND 1000000)
    )""")
    op.create_index(
        "ix_referral_rewards_paid_at", "referral_rewards", ["paid_at"], if_not_exists=True
    )
    op.create_index(
        "ix_referral_rewards_referrer_id", "referral_rewards", ["referrer_id"], if_not_exists=True
    )
    op.execute(
        "REVOKE DELETE, UPDATE ON referral_rewards, personal_codes, referral_journeys FROM bharatpath_app"
    )
    op.execute(
        "GRANT UPDATE(started_at, registered_at, referred_id) ON referral_journeys TO bharatpath_app"
    )
    op.execute(erase_with_referrals(_erasure()))


def erase_with_referrals(source: str) -> str:
    anchor = "DELETE FROM course_views WHERE user_id = p_user_id;"
    assert source.count(anchor) == 1
    deletes = """
          DELETE FROM referral_journeys WHERE referrer_id=p_user_id OR referred_id=p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('referral_journeys', n);
          DELETE FROM personal_codes WHERE user_id=p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('personal_codes', n);
          """
    return source.replace(anchor, deletes + anchor)


def downgrade():
    op.execute(_erasure())
    op.execute("DROP TRIGGER candidate_personal_code ON users")
    op.execute("DROP FUNCTION on_candidate_created()")
    op.execute("DROP FUNCTION issue_personal_code(uuid)")
    op.execute("DROP TABLE referral_rewards, referral_journeys, personal_codes")
    op.execute("DELETE FROM staff_role_permissions WHERE permission='referrals.configure'")
    _permissions(False)
