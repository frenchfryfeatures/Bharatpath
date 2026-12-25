"""What the question writer is told for an employer's interview, and that the
practice interview's own instructions did not move."""

from __future__ import annotations

import dataclasses

from app.modules.ai_interviews import domain
from app.modules.interview import openai_questioner as writer
from app.modules.interview.questions import AskedInThisSession, JobForInterview, QuestionContext

JOB = JobForInterview(
    title="Accounts <b>Executive</b>",
    description="Keep the books of three clients.",
    responsibilities=("Close the monthly books",),
    requirements=("Tally",),
    ideas=("How do you handle a late invoice?",),
)
PRACTICE = QuestionContext(
    session_number=1,
    index=1,
    total=6,
    language="en-IN",
    resume_text="Two years in accounts.",
    onboarding=(),
    earlier_questions=("Walk me through a month-end close.",),
    this_session=(AskedInThisSession("Tell me about your work.", "I kept ledgers."),),
)


def test_the_writer_reads_the_job_its_duties_and_the_employers_ideas() -> None:
    told = writer.user_text(dataclasses.replace(PRACTICE, job=JOB))
    for piece in (*JOB.responsibilities, *JOB.requirements, *JOB.ideas, JOB.description):
        assert piece in told
    assert "Accounts &lt;b&gt;Executive&lt;/b&gt;" in told, "an employer's text is never markup"


def test_the_writer_never_sees_a_company_a_salary_or_a_threshold() -> None:
    assert {f.name for f in dataclasses.fields(JobForInterview)} == {
        "title",
        "description",
        "responsibilities",
        "requirements",
        "ideas",
    }


def test_a_practice_interview_hears_nothing_of_any_job() -> None:
    told = writer.user_text(PRACTICE)
    assert "<job>" not in told and "<employer_ideas>" not in told
    assert "<job>" not in writer.INSTRUCTIONS
    assert writer.PROMPT_VERSION != writer.EMPLOYER_PROMPT_VERSION


def test_the_employers_writer_is_told_how_long_an_answer_may_be() -> None:
    """The words are typed in the instructions, and the limit is a number
    elsewhere: change one and this asks for the other."""
    minutes = {2: "two", 3: "three"}[domain.ANSWER_SECONDS // 60]
    assert f"for up to {minutes} minutes." in writer.EMPLOYER_INSTRUCTIONS


def test_the_employers_writer_may_not_ask_what_an_employer_may_not() -> None:
    said = writer.EMPLOYER_INSTRUCTIONS
    for topic in ("age", "date of birth", "marital status", "caste", "religion", "disability"):
        assert topic in said
    assert "salary history" in said


def test_each_writer_uses_its_own_instructions() -> None:
    practice = writer.OpenAIQuestionProvider(model_id="m")
    employer = writer.OpenAIEmployerQuestionProvider(model_id="m")
    assert (practice.instructions, practice.prompt_version) == (
        writer.INSTRUCTIONS,
        writer.PROMPT_VERSION,
    )
    assert (employer.instructions, employer.prompt_version) == (
        writer.EMPLOYER_INSTRUCTIONS,
        writer.EMPLOYER_PROMPT_VERSION,
    )
