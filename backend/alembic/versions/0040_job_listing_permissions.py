"""Two permissions for the job-listing pages, and one head again (2026-12-15).

Two branches reached 0038 at the same time: `uat` added staff roles and
permissions (0036, 0037, 0038_lower_case_emails) and this branch added the
company career-site pipeline (0038, 0039). This revision joins them.

The admin routes for company listings (`/admin/external-jobs`) and the
government recruitment directory (`/admin/government-job-sources`) were guarded
by the old `PLATFORM_ADMIN` role check. Under `uat`'s model they are two
permissions, `external_jobs.manage` and `government_sources.manage`. Both are
held by SUPER_ADMIN and OPERATIONS_ADMIN and by no other built-in role, which
is what the old check granted. A built-in role somebody has edited keeps the
set it was given: those two permissions are added to it from the role editor.

Only the CHECK on `staff_role_permissions` changes: a key the constraint does not
list cannot be stored, so a custom role could not be given either. The list is
frozen here; `tests/integration/test_access_management.py` holds the live
constraint equal to `GRANTABLE`.

Revision ID: 0040_job_listing_permissions
Revises: 0039_publish_external_text, 0038_lower_case_emails
Create Date: 2026-12-15
"""

from __future__ import annotations

from alembic import op

revision = "0040_job_listing_permissions"
down_revision = ("0039_publish_external_text", "0038_lower_case_emails")
branch_labels = None
depends_on = None

NEW_KEYS = ("external_jobs.manage", "government_sources.manage")

#: Every grantable permission before this revision, frozen.
BEFORE = (
    "accounts.create",
    "accounts.resend_invitation",
    "admins.view",
    "analytics.view",
    "candidate_contact.view",
    "candidates.leads",
    "candidates.view",
    "catalogues.edit",
    "catalogues.import",
    "catalogues.resolve",
    "catalogues.view",
    "courses.manage",
    "courses.publish",
    "courses.view",
    "dashboard.view",
    "discounts.manage",
    "discounts.view",
    "disputes.resolve",
    "disputes.view",
    "employers.approve_kyb",
    "employers.view",
    "insights.configure",
    "institutes.manage_seats",
    "institutes.view",
    "integrity.resolve",
    "integrity.view",
    "kyb.view",
    "notifications.suppress",
    "organisations.suspend",
    "organisations.view",
    "recordings.listen",
    "resume.download",
    "support.reply",
    "support.view",
    "taxonomy.create",
    "taxonomy.edit",
    "taxonomy.import",
    "taxonomy.view",
)


def _quoted(keys: tuple[str, ...]) -> str:
    return ", ".join("'" + key + "'" for key in keys)


def _constraint(keys: tuple[str, ...]) -> None:
    # The baseline builds this table from the current models, so on a database
    # made from it the constraint already lists the new keys: replace either way.
    op.execute(
        "ALTER TABLE staff_role_permissions "
        "DROP CONSTRAINT IF EXISTS ck_staff_role_permissions_grantable"
    )
    op.execute(
        "ALTER TABLE staff_role_permissions ADD CONSTRAINT "
        f"ck_staff_role_permissions_grantable CHECK (permission IN ({_quoted(keys)}))"
    )


def upgrade() -> None:
    _constraint(BEFORE + NEW_KEYS)


def downgrade() -> None:
    op.execute(
        f"DELETE FROM staff_role_permissions WHERE permission IN ({_quoted(NEW_KEYS)})"
    )
    _constraint(BEFORE)
