from sqlalchemy import String, UniqueConstraint, true
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.core.mixins import Timestamps, UUIDPrimaryKey


class GovernmentJobSource(Base, UUIDPrimaryKey, Timestamps):
    __tablename__ = "government_job_sources"
    __table_args__ = (UniqueConstraint("homepage", name="uq_government_job_source_homepage"),)

    source_key: Mapped[str] = mapped_column(String(160), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    homepage: Mapped[str] = mapped_column(String(2048))
    state: Mapped[str] = mapped_column(String(100))
    category: Mapped[str | None] = mapped_column(String(100))
    enabled: Mapped[bool] = mapped_column(server_default=true())
    imports_notices: Mapped[bool]
