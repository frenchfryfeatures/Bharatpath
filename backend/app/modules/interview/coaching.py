"""Candidate-facing coaching contract shared by structured output and the report API."""

from collections.abc import Sequence
from typing import Annotated, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)]
Level = Literal["STRONG", "DEVELOPING", "FOCUS_AREA"]
#: What the model puts around a quote. The page adds its own marks.
_AROUND_A_QUOTE = " \t\n\"'“”‘’…."  # noqa: RUF001


class CoachingModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class StarPart(CoachingModel):
    status: Literal["Present", "Partial", "Missing"]
    observation: Text


class Star(CoachingModel):
    situation: StarPart
    task: StarPart
    action: StarPart
    result: StarPart


class Skill(CoachingModel):
    name: Text
    level: Level
    reasoning: Text


class AnswerCoach(CoachingModel):
    question_code: Text
    evidence: Text | None
    strength: Text | None
    gap: Text | None
    interviewer_perspective: Text
    next_step: Text
    improved_answer: Text
    follow_up: Text
    star: Star | None
    role_skills: list[Skill] = Field(max_length=2)


class Insight(CoachingModel):
    observation: Text
    question_codes: list[Text] = Field(min_length=1, max_length=6)


class DimensionInsights(CoachingModel):
    STRUCTURE: Insight
    SPECIFICITY: Insight
    OWNERSHIP: Insight
    RELEVANCE: Insight
    CLARITY: Insight

    def each(self) -> list[Insight]:
        return [getattr(self, name) for name in type(self).model_fields]


class Quoted(Protocol):
    question_code: str
    evidence: str | None


def check_evidence(
    *, answers: Sequence[Quoted], insights: Sequence[Insight], transcripts: dict[str, str]
) -> None:
    """Each spoken answer covered once, and nothing said about any other. A quote
    that is not in the transcript, a translation included, is dropped without
    losing valid feedback. Shared with the feedback an employer reads."""
    codes = {a.question_code for a in answers}
    if codes != transcripts.keys() or len(codes) != len(answers):
        raise ValueError("Coaching must cover each spoken answer exactly once")
    for insight in insights:
        if not set(insight.question_codes) <= codes:
            raise ValueError("Unknown evidence reference")
    for answer in answers:
        quote = (answer.evidence or "").strip(_AROUND_A_QUOTE)
        said = quote and quote in transcripts[answer.question_code]
        answer.evidence = quote if said else None


class Coaching(CoachingModel):
    dimensions: DimensionInsights
    summary: Text
    strengths: list[Insight] = Field(max_length=3)
    priorities: list[Insight] = Field(min_length=1, max_length=3)
    practice_plan: list[Text] = Field(min_length=3, max_length=3)
    answers: list[AnswerCoach] = Field(min_length=1, max_length=6)

    def verify(self, transcripts: dict[str, str]) -> None:
        check_evidence(
            answers=self.answers,
            insights=[*self.strengths, *self.priorities, *self.dimensions.each()],
            transcripts=transcripts,
        )
