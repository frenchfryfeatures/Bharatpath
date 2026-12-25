"""Upgrade the configured local database before starting the development servers."""

from __future__ import annotations

import os
from urllib.parse import urlsplit

from alembic import command
from alembic.config import Config


def local_pair(app_url: str, migrator_url: str) -> bool:
    app, owner = urlsplit(app_url), urlsplit(migrator_url)
    local = {"127.0.0.1", "localhost", "::1"}
    return (
        all(
            db.scheme in {"postgresql", "postgresql+asyncpg"}
            and db.hostname in local
            and not db.query
            and "," not in db.netloc
            and not db.fragment
            for db in (app, owner)
        )
        and (app.port or 5432) == (owner.port or 5432)
        and app.path == owner.path
        and len(app.path) > 1
    )


def main() -> None:
    if os.getenv("ENVIRONMENT", "local") != "local":
        return
    if not local_pair(os.getenv("DATABASE_URL", ""), os.getenv("DATABASE_URL_MIGRATOR", "")):
        print("Skipping automatic upgrade. Configure matching local database URLs.")
        return
    command.upgrade(Config("alembic.ini"), "head")


if __name__ == "__main__":
    main()
