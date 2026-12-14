"""Built-in roles are editable, and asking why is a choice per role (2026-12-14).

* `staff_roles.reason_exceptions` -- the sensitive permissions where a role
  differs from its default about asking for a reason: SUPER_ADMIN's default is
  not to ask, every other role's is to ask
  (`app.core.staff_permissions.waived_reasons`).
* A built-in role may now hold `staff_role_permissions` rows, which replace the
  set the code gives it. SUPER_ADMIN never: it is always everything. A built-in
  role is still never archived (`guard_staff_role_write`, unchanged).
* The two catalogue functions of 0036 read those rows when a built-in role has
  any, and the code's frozen list only when it has none.

Revision ID: 0037_editable_built_in_roles
Revises: 0036_staff_access
Create Date: 2026-12-14
"""

from __future__ import annotations

from alembic import op

revision = "0037_editable_built_in_roles"
down_revision = "0036_staff_access"
branch_labels = None
depends_on = None

#: The system roles the code gives `catalogues.view` and `catalogues.resolve`,
#: frozen as in 0036; a test holds it equal to `roles_granting`. It counts only
#: for a role nobody has edited.
CATALOGUE_SYSTEM_ROLES = ("OPERATIONS_ADMIN", "SUPER_ADMIN", "TAXONOMY_MANAGER")


def upgrade() -> None:
    # The baseline builds this table from the current models, so on a database
    # built from it the column is there already.
    op.execute(
        "ALTER TABLE staff_roles "
        "ADD COLUMN IF NOT EXISTS reason_exceptions text[] NOT NULL DEFAULT '{}'"
    )
    _permission_guard("r.is_system AND r.key = 'SUPER_ADMIN'", "SUPER_ADMIN is always everything")
    _catalogue_functions(built_in_rows_count=True)


def downgrade() -> None:
    """Built-in roles go back to what the code says."""
    op.execute(
        "DELETE FROM staff_role_permissions p USING staff_roles r "
        "WHERE r.id = p.role_id AND r.is_system"
    )
    _permission_guard("r.is_system", "a system role''s permissions are code")
    _catalogue_functions(built_in_rows_count=False)
    op.execute("ALTER TABLE staff_roles DROP COLUMN IF EXISTS reason_exceptions")


def _permission_guard(fixed: str, why: str) -> None:
    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION guard_staff_role_permission_write()
        RETURNS TRIGGER
        SET search_path = public, pg_temp
        AS $$
        DECLARE
          r staff_roles%ROWTYPE;
        BEGIN
          SELECT * INTO r FROM staff_roles
           WHERE id = CASE TG_OP WHEN 'DELETE' THEN OLD.role_id ELSE NEW.role_id END;
          IF {fixed} THEN
            RAISE EXCEPTION 'STAFF_ROLE_GUARD: {why}'
              USING ERRCODE = 'check_violation';
          END IF;
          IF r.status <> 'ACTIVE' THEN
            RAISE EXCEPTION 'STAFF_ROLE_GUARD: an archived role does not change'
              USING ERRCODE = 'check_violation';
          END IF;
          RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
        END;
        $$ LANGUAGE plpgsql;
        """
    )


def _catalogue_functions(*, built_in_rows_count: bool) -> None:
    """`taxonomy_is_admin` ("may resolve") and `taxonomy_staff_can_read`. Their
    grants and the policies from 0036 stay as they are."""
    listed = ", ".join(f"'{key}'" for key in CATALOGUE_SYSTEM_ROLES)
    for name, permission in (
        ("taxonomy_is_admin", "catalogues.resolve"),
        ("taxonomy_staff_can_read", "catalogues.view"),
    ):
        has_row = (
            "EXISTS(SELECT 1 FROM staff_role_permissions p "
            f"WHERE p.role_id=r.id AND p.permission='{permission}')"
        )
        if built_in_rows_count:
            holds = (
                f"(r.is_system AND r.key IN ({listed}) AND NOT EXISTS("
                "SELECT 1 FROM staff_role_permissions p WHERE p.role_id=r.id)) "
                f"OR {has_row}"
            )
        else:
            holds = f"(r.is_system AND r.key IN ({listed})) OR (NOT r.is_system AND {has_row})"
        op.execute(
            f"""
            CREATE OR REPLACE FUNCTION {name}(p_actor uuid) RETURNS boolean
            LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
              SELECT EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id
                JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=p_actor
                AND m.role='PLATFORM_STAFF' AND EXISTS(
                  SELECT 1 FROM staff_role_assignments a
                    JOIN staff_roles r ON r.id=a.role_id AND r.status='ACTIVE'
                   WHERE a.user_id=p_actor AND a.revoked_at IS NULL
                     AND a.scope_tenant_ids IS NULL
                     AND (a.expires_at IS NULL OR a.expires_at > now())
                     AND ({holds}))
                AND m.status='ACTIVE' AND u.status='ACTIVE' AND u.pool='BUSINESS'
                AND t.type='PLATFORM' AND t.status='ACTIVE')
            $$;
            """
        )
