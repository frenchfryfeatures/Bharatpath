"""Resume builder: Reactive Resume layouts, fonts, accents and the photo switch (2026-12-03).

* `resume_builder_drafts.style` -- the candidate's font, accent colour and
  whether their profile photo is printed (`schemas.DraftStyle`). `{}` is the
  template's own look with no photo, which is what every existing draft gets:
  nobody's photo appears on a resume they did not choose to put it on.
* The template CHECK widens from four keys to thirteen. The four existing
  keys stay (classic, modern, minimal, sidebar), so no stored draft changes.

The baseline builds the table from the current model on a fresh database, so
both steps are idempotent. The key list is frozen here, as written on this
day; `domain.TEMPLATE_KEYS` is held equal to the model's CHECK by the schema
guard tests.
"""

from alembic import op

revision = "0036_resume_builder_styles"
down_revision = "0035_taxonomy_neutral_names"
branch_labels = None
depends_on = None

_KEYS = (
    "classic",
    "modern",
    "minimal",
    "sidebar",
    "executive",
    "corporate",
    "professional",
    "elegant",
    "structured",
    "timeline",
    "prestige",
    "spotlight",
    "contemporary",
)
_BEFORE = ("classic", "modern", "sidebar", "minimal")


def _check(keys: tuple[str, ...]) -> str:
    return "template_key IN (" + ", ".join(f"'{k}'" for k in keys) + ")"


def upgrade() -> None:
    op.execute(
        "ALTER TABLE resume_builder_drafts "
        "ADD COLUMN IF NOT EXISTS style jsonb NOT NULL DEFAULT '{}'::jsonb"
    )
    op.execute(
        "ALTER TABLE resume_builder_drafts DROP CONSTRAINT IF EXISTS ck_resume_builder_drafts_template"
    )
    op.execute(
        "ALTER TABLE resume_builder_drafts ADD CONSTRAINT ck_resume_builder_drafts_template "
        f"CHECK ({_check(_KEYS)})"
    )


def downgrade() -> None:
    # A draft on a new layout goes back to the default rather than blocking.
    op.execute(
        f"UPDATE resume_builder_drafts SET template_key = 'classic' WHERE NOT ({_check(_BEFORE)})"  # noqa: S608 - frozen constants
    )
    op.execute(
        "ALTER TABLE resume_builder_drafts DROP CONSTRAINT IF EXISTS ck_resume_builder_drafts_template"
    )
    op.execute(
        "ALTER TABLE resume_builder_drafts ADD CONSTRAINT ck_resume_builder_drafts_template "
        f"CHECK ({_check(_BEFORE)})"
    )
    op.execute("ALTER TABLE resume_builder_drafts DROP COLUMN IF EXISTS style")
