"""Four job-taxonomy options renamed to keep invariant 6 (2026-12-03).

The seed catalogue (`data/job_taxonomy.json`, 0023) carried an SAP finance
role, an insurance role, a banking category and one of its roles under names
that `scripts/check_vocabulary.py` refuses: invariant 6 bars that financial
vocabulary from the codebase, and the catalogue is both code and
copy every candidate reads. The seed now uses neutral names for the same jobs.

Every deploy re-runs the seeder, which finds an option by its id (a UUID5 of
the old name) or by its current name. Changing only the seed would therefore
add the new names beside the old ones on every database that already has
them. So the existing rows are renamed here, in place and by id, exactly as an
admin rename does (`taxonomy.service.write_option`): name, normalized name,
slug and version, then the catalogue revision so clients drop their caches.
The ids do not change, so every profile that picked one still resolves it, and
a profile's stored label stays the snapshot it always was.

A row that is gone, or whose new name is already taken under its parent, is
left alone. On a fresh database the rows do not exist yet and the seeder
writes the new names directly.
"""

from alembic import op
from sqlalchemy import text

revision = "0035_taxonomy_neutral_names"
down_revision = "0034_erase_taxonomy_submissions"
branch_labels = None
depends_on = None

#: (table, parent column, seeded id, new name). The ids are the seeder's
#: UUID5 keys for the original names, so no old name needs writing down.
RENAMES = (
    ("job_roles", "category_id", "be725df9-2d2e-5a07-8c6b-a17c3e43810b", "SAP FI/CO Consultant"),
    ("job_roles", "category_id", "d7430e94-3bfc-500e-afa6-da03553216bf", "Insurance Risk Assessor"),
    ("role_categories", "department_id", "1963ac03-db57-5a29-a2ab-987023c46642", "Credit & Risk"),
    ("job_roles", "category_id", "bcd4635f-71b1-51a3-ad3e-02b5cb3dfff1", "Retail Credit Officer"),
)


def upgrade() -> None:
    from app.modules.taxonomy.domain import normalize, slug_for

    bind = op.get_bind()
    renamed = 0
    for table, parent, option_id, name in RENAMES:
        result = bind.execute(
            text(
                f"""
                UPDATE {table} AS o
                SET name = :name, normalized_name = :normalized, slug = :slug,
                    version = o.version + 1, updated_at = now()
                WHERE o.id = :id AND o.deleted_at IS NULL
                  AND NOT EXISTS (
                    SELECT 1 FROM {table} AS t
                    WHERE t.{parent} = o.{parent} AND t.id <> o.id
                      AND t.normalized_name = :normalized AND t.deleted_at IS NULL
                  )
                """  # noqa: S608 - fixed identifiers from RENAMES
            ),
            {"id": option_id, "name": name, "normalized": normalize(name), "slug": slug_for(name)},
        )
        renamed += result.rowcount or 0
    if renamed:
        op.execute("UPDATE taxonomy_revision SET revision = revision + 1 WHERE id = 1")


def downgrade() -> None:
    # The old names are what invariant 6 forbids writing down. Restoring them
    # is an admin rename in the console, if counsel ever clears it.
    pass
