"""No estimated activity: comparisons, supported fields and exact completeness weights."""

import pytest
from pydantic import ValidationError

from app.modules.profile_insights.domain import comparison, default_config, strength
from app.modules.profile_insights.schemas import ConfigRequest


def test_comparison_never_invents_a_percentage_from_zero():
    assert comparison(5, 0) == {"current": 5, "previous": 0, "change": 5, "percent_change": None}
    assert comparison(0, 0)["percent_change"] is None
    assert comparison(15, 10)["percent_change"] == 50
    assert comparison(0, 10)["percent_change"] == -100


def test_strength_uses_only_real_applicable_profile_fields_and_admin_rules():
    rules = default_config()["rules"]
    assert strength({}, rules)["score"] == 0
    full = {rule["key"]: True for rule in rules}
    full["work_status"] = "EXPERIENCED"
    assert strength(full, rules)["score"] == 100
    fresher = {**full, "work_status": "FRESHER", "company_name": ""}
    assert strength(fresher, rules)["score"] == 100
    modified = [
        {**rule, "enabled": rule["key"] == "headline", "weight": 20, "benefit": "Custom benefit"}
        for rule in rules
    ]
    assert strength({}, modified)["next_steps"][0]["benefit"] == "Custom benefit"
    assert strength({"headline": "Engineer"}, modified)["score"] == 100


def test_config_rejects_unknown_or_duplicate_fields_and_empty_strength():
    config = {**default_config(), "version": 0}
    ConfigRequest(**config)
    for rules in ([{**config["rules"][0], "key": "unsupported"}], [config["rules"][0]] * 2, []):
        with pytest.raises(ValidationError):
            ConfigRequest(**{**config, "rules": rules})


def test_legacy_placeholder_skills_do_not_inflate_strength():
    rules = [rule for rule in default_config()["rules"] if rule["key"] == "key_skills"]
    assert strength({"key_skills": ["General"]}, rules)["score"] == 0
    assert strength({"key_skills": ["SAP"]}, rules)["score"] == 100


def test_a_profile_with_every_required_item_reaches_100_without_optional_ones():
    """2026-11-23: an unwritten headline or a missing photo held a complete
    profile at 85% with no way forward. They are suggestions now."""
    rules = default_config()["rules"]
    required = {rule["key"]: True for rule in rules if rule["key"] not in {"headline", "photo"}}
    required["work_status"] = "EXPERIENCED"
    result = strength(required, rules)
    assert result["score"] == 100
    assert [step["key"] for step in result["next_steps"]] == ["headline", "photo"]
    assert all(step["optional"] for step in result["next_steps"])


def test_required_steps_come_before_optional_suggestions():
    steps = strength({}, default_config()["rules"])["next_steps"]
    optional = [step["optional"] for step in steps]
    assert optional == sorted(optional)


def test_optional_items_do_not_promise_progress_and_gains_use_applicable_weights():
    rules = default_config()["rules"]
    facts = {"work_status": "FRESHER", "full_name": "Student"}
    report = strength(facts, rules)
    for step in report["next_steps"]:
        updated = strength({**facts, step["key"]: True}, rules)
        assert step["gain"] == updated["score"] - report["score"]
        if step["optional"]:
            assert step["gain"] == 0
