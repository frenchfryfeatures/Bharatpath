from app.modules.resume.preview_sections import preview_sections
from app.modules.resume.structuring import StructuredResume


def test_saved_sections_keep_jobs_separate_and_skip_empty_fields() -> None:
    doc = StructuredResume.model_validate(
        {
            "experience": [
                {"job_title": "Developer", "company": "North", "highlights": ["- Built tools"]},
                {"company": "South", "skills_used": ["Python"]},
            ],
            "skills": ["SQL"],
            "other_sections": [{"heading": "Community", "items": ["Mentoring"]}],
        }
    )
    sections = preview_sections(doc, "unused")
    assert [row["heading"] for row in sections] == ["Experience", "Skills", "Community"]
    first, second = sections[0]["entries"]
    assert first["title"] == "Developer at North"
    assert first["bullets"] == ["Built tools"]
    assert second["tags"] == ["Python"]


def test_legacy_preview_preserves_unlabelled_lines_and_bullets() -> None:
    sections = preview_sections(None, "Intro\nSummary: Hello\nEXPERIENCE\n- First\n- Second")
    assert [row["heading"] for row in sections] == ["Resume details", "Summary", "Experience"]
    assert sections[0]["entries"][0]["paragraphs"] == ["Intro"]
    assert sections[1]["entries"][0]["paragraphs"] == ["Hello"]
    assert sections[2]["entries"][0]["bullets"] == ["First", "Second"]
    assert preview_sections(None, "") == []
