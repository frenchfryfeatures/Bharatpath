"""Candidate-facing coaching contract shared by structured output and the report API."""

from typing import Annotated, Literal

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


class Coaching(CoachingModel):
    dimensions: DimensionInsights
    summary: Text
    strengths: list[Insight] = Field(max_length=3)
    priorities: list[Insight] = Field(min_length=1, max_length=3)
    practice_plan: list[Text] = Field(min_length=3, max_length=3)
    answers: list[AnswerCoach] = Field(min_length=1, max_length=6)

    def verify(self, transcripts: dict[str, str]) -> None:
        codes = {a.question_code for a in self.answers}
        if codes != transcripts.keys() or len(codes) != len(self.answers):
            raise ValueError("Coaching must cover each spoken answer exactly once")
        observations = [getattr(self.dimensions, k) for k in DimensionInsights.model_fields]
        for insight in self.strengths + self.priorities + observations:
            if not set(insight.question_codes) <= codes:
                raise ValueError("Unknown evidence reference")
        for answer in self.answers:
            # Drop inexact extracts (including translations) without losing valid feedback.
            quote = (answer.evidence or "").strip(_AROUND_A_QUOTE)
            said = quote and quote in transcripts[answer.question_code]
            answer.evidence = quote if said else None
