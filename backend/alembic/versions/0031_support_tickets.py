"""Support conversations become tracked tickets (2026-11-27).

On `support_threads`: a ticket number issued by the database (`BP-000042`
when printed), staff's `priority`, and `assigned_to`. Existing rows get a
number in the order they were made, NORMAL priority, and nobody assigned.

`support_thread_events` is each ticket's history: opened, every message (by
kind, never the words), closed, reopened, priority, assignment, and staff's
internal notes. Append-only: the app role holds no UPDATE or DELETE. Each
existing thread is given its CREATED row so no ticket's history starts
blank.

The baseline builds the new table and columns from the models on a fresh
database, so every step here runs only when what it adds is missing. The
history holds staff's notes about a person, so it is erased with them:
`erase_candidate` is replaced, 0029's plus the history (by thread).
"""

import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0031_support_tickets"
down_revision = "0030_interview_device_scope"
branch_labels = None
depends_on = None

APP_ROLE = "bharatpath_app"

#: Frozen here: `support.domain` on the day this ran.
_PRIORITIES = "priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')"
_KINDS = (
    "kind IN ('CREATED', 'USER_MESSAGE', 'STAFF_REPLY', 'CLOSED', 'REOPENED', "
    "'PRIORITY_CHANGED', 'ASSIGNED', 'NOTE')"
)
_NOTE = (
    "(kind = 'NOTE') = (note IS NOT NULL) AND "
    "(note IS NULL OR char_length(btrim(note)) BETWEEN 1 AND 2000)"
)


def _previous():
    path = Path(__file__).with_name("0029_support_conversations.py")
    spec = importlib.util.spec_from_file_location("_bp_0029_support_conversations", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_ANCHOR = "          DELETE FROM support_messages\n"
_EVENTS_DELETE = """          DELETE FROM support_thread_events
           WHERE thread_id IN (SELECT id FROM support_threads WHERE user_id = p_user_id);
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('support_thread_events', n);
"""


def erase_with_ticket_history() -> str:
    source = _previous().erase_with_support()
    assert source.count(_ANCHOR) == 1
    return source.replace(_ANCHOR, _EVENTS_DELETE + _ANCHOR)


def upgrade() -> None:
    _add_ticket_columns()
    _create_events()
    op.execute(f"REVOKE UPDATE, DELETE ON support_thread_events FROM {APP_ROLE}")
    op.execute(erase_with_ticket_history())


def downgrade() -> None:
    op.execute(_previous().erase_with_support())
    op.drop_table("support_thread_events", if_exists=True)
    op.execute("DROP INDEX IF EXISTS ix_support_threads_assigned_to")
    op.execute("ALTER TABLE support_threads DROP CONSTRAINT IF EXISTS ck_support_threads_priority")
    for column in ("assigned_to", "priority", "ticket_number"):
        op.execute(f"ALTER TABLE support_threads DROP COLUMN IF EXISTS {column}")


def _columns() -> set[str]:
    return {c["name"] for c in sa.inspect(op.get_bind()).get_columns("support_threads")}


def _add_ticket_columns() -> None:
    columns = _columns()
    if "ticket_number" not in columns:
        # Numbers existing rows in the order the table returns them; order
        # them by age first so the oldest ticket has the lowest number.
        op.execute("ALTER TABLE support_threads ADD COLUMN ticket_number bigint")
        op.execute(
            "UPDATE support_threads t SET ticket_number = o.n FROM ("
            " SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM support_threads"
            ") o WHERE o.id = t.id"
        )
        op.execute(
            "ALTER TABLE support_threads ALTER COLUMN ticket_number SET NOT NULL, "
            "ALTER COLUMN ticket_number ADD GENERATED ALWAYS AS IDENTITY"
        )
        op.execute(
            "SELECT setval(pg_get_serial_sequence('support_threads', 'ticket_number'), "
            "coalesce((SELECT max(ticket_number) FROM support_threads), 0) + 1, false)"
        )
        op.execute(
            "ALTER TABLE support_threads ADD CONSTRAINT "
            "support_threads_ticket_number_key UNIQUE (ticket_number)"
        )
    if "priority" not in columns:
        op.add_column(
            "support_threads",
            sa.Column("priority", sa.String(8), nullable=False, server_default="NORMAL"),
        )
        op.create_check_constraint("ck_support_threads_priority", "support_threads", _PRIORITIES)
    if "assigned_to" not in columns:
        op.add_column(
            "support_threads",
            sa.Column(
                "assigned_to",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="RESTRICT"),
            ),
        )
        op.create_index("ix_support_threads_assigned_to", "support_threads", ["assigned_to"])


def _create_events() -> None:
    if sa.inspect(op.get_bind()).has_table("support_thread_events"):
        return
    op.create_table(
        "support_thread_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "thread_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("support_threads.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("actor", sa.String(8), nullable=False),
        sa.Column(
            "actor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("from_state", sa.String(16)),
        sa.Column("to_state", sa.String(16)),
        sa.Column("detail", postgresql.JSONB),
        sa.Column("note", sa.Text),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.clock_timestamp(),
        ),
        sa.CheckConstraint(_KINDS, name="ck_support_thread_events_kind"),
        sa.CheckConstraint("actor IN ('USER', 'STAFF')", name="ck_support_thread_events_actor"),
        sa.CheckConstraint(_NOTE, name="ck_support_thread_events_note"),
    )
    op.create_index(
        "ix_support_thread_events_thread", "support_thread_events", ["thread_id", "created_at"]
    )
    op.create_index("ix_support_thread_events_actor_id", "support_thread_events", ["actor_id"])
    # No ticket's history starts blank: each existing one was opened by its
    # candidate when it was made.
    op.execute(
        "INSERT INTO support_thread_events (id, thread_id, kind, actor, actor_id, to_state, "
        "created_at) SELECT gen_random_uuid(), id, 'CREATED', 'USER', user_id, 'OPEN', created_at "
        "FROM support_threads"
    )
