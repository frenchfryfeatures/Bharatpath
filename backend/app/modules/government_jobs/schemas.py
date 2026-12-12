from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, HttpUrl, StringConstraints, field_validator

from app.core.reference import INDIAN_STATES

SourceName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
SourceLabel = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
SOURCE_REGIONS = frozenset({"All India", *(region.name for region in INDIAN_STATES)})


class SourceFields(BaseModel):
    name: SourceName
    homepage: HttpUrl
    state: SourceLabel
    category: SourceLabel | None = None

    @field_validator("homepage")
    @classmethod
    def is_public_https(cls, url: HttpUrl) -> HttpUrl:
        if url.scheme != "https" or url.username is not None or url.password is not None:
            raise ValueError("Enter an HTTPS website URL without credentials")
        return url

    @field_validator("state")
    @classmethod
    def is_known_region(cls, state: str) -> str:
        if state not in SOURCE_REGIONS:
            raise ValueError("Select a state, union territory or All India")
        return state


class PublicSource(SourceFields):
    model_config = ConfigDict(from_attributes=True)

    source_key: str


class AdminSource(PublicSource):
    id: UUID
    enabled: bool
    imports_notices: bool
