"""No estimated activity: comparisons, supported fields and shared profile completion."""

import pytest
from pydantic import ValidationError

from app.modules.profile_insights.domain import comparison, default_config, strength
from app.modules.profile_insights.schemas import ConfigRequest


def test_comparison_never_invents_a_percentage_from_zero():
    assert comparison(5, 0) == {"current": 5, "previous": 0, "change": 5, "percent_change": None}
    assert comparison(0, 0)["percent_change"] is None
    assert comparison(15, 10)["percent_change"] == 50
    assert comparison(0, 10)["percent_change"] == -100


def test_config_rejects_unknown_or_duplicate_fields_and_empty_strength():
    config = {**default_config(), "version": 0}
    ConfigRequest(**config)
    for rules in ([{**config["rules"][0], "key": "unsupported"}], [config["rules"][0]] * 2, []):
        with pytest.raises(ValidationError):
            ConfigRequest(**{**config, "rules": rules})


def test_staff_rules_never_change_completion_or_hide_required_answers():
    rules = [
        {**rule, "enabled": rule["key"] == "headline", "weight": 20, "benefit": "Custom benefit"}
        for rule in default_config()["rules"]
    ]
    missing = [("current_city", "Current city"), ("phone", "Mobile number")]
    for percent in (0, 81):
        report = strength({}, rules, percent, missing)
        assert report["score"] == percent
        steps = report["next_steps"]
        assert [s["key"] for s in steps] == ["current_city", "phone", "headline"]
        assert [s["optional"] for s in steps] == [False, False, True]
        assert steps[1]["label"] == "Mobile number"
        assert steps[2]["benefit"] == "Custom benefit"
        assert all(s["gain"] == 0 for s in steps)
        assert strength({"headline": "Engineer"}, rules, percent, missing)["score"] == percent


def test_legacy_placeholder_skills_still_suggest_adding_a_real_skill():
    rules = [rule for rule in default_config()["rules"] if rule["key"] == "key_skills"]
    assert strength({"key_skills": ["General"]}, rules, 0, [])["next_steps"]
    assert not strength({"key_skills": ["SAP"]}, rules, 0, [])["next_steps"]


@pytest.mark.parametrize("status", ["FRESHER", "EXPERIENCED"])
def test_complete_profile_only_has_optional_suggestions_in_priority_order(status):
    rules = default_config()["rules"]
    result = strength({"work_status": status}, rules, 100, [])
    assert result["score"] == 100
    assert [s["key"] for s in result["next_steps"]] == ["key_skills", "resume", "headline", "photo"]
    assert all(s["optional"] and s["gain"] == 0 for s in result["next_steps"])
    rules[-1]["weight"] = 100
    assert strength({}, rules, 100, [])["next_steps"][0]["key"] == "photo"
    assert strength({"key_skills": ["SAP"], "resume": True}, rules, 100, [])["score"] == 100
