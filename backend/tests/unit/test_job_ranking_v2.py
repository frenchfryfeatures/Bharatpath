import uuid
from datetime import UTC, datetime, timedelta

from app.modules.jobs.domain import JobFacts, MatchTerms, MatchWeights
from app.modules.jobs.engine import qualifies
from app.modules.jobs.ranking import Listing, order, rank, similarity
from app.modules.jobs.semantic import clean


def test_full_inventory_and_independent_interests() -> None:
    now = datetime.now(UTC)
    data = JobFacts(title="Data analyst", skills=["SQL"])
    sales = JobFacts(title="Sales manager", skills=["Negotiation"])
    profile = MatchTerms.build(skills=["SQL"], titles=["Data analyst"])

    def score(facts: JobFacts, days: int, company: str):
        item = Listing(uuid.uuid4(), company, company, now - timedelta(days=days), facts, None, 0)
        return rank(
            item,
            profile=profile,
            preferred=["Data analyst"],
            weights=MatchWeights(),
            signals=[(data, 1, True), (sales, 0.2, True)],
            now=now,
            mode="feed",
        )

    older = score(data, 40, "A")
    newer = [score(sales, 0, "B") for _ in range(305)]
    assert order([*newer, older])[0] == older
    assert older.features["applied"] > newer[0].features["applied"]
    assert similarity(data, sales) == 0
    assert qualifies("reporting analyst", older.job, 0)
    assert not qualifies("Java", older.job, 0)
    group = order([score(data, 0, "A") for _ in range(4)] + [score(data, 1, "B")])
    assert group[2].job.company == "B"


def test_semantic_redaction() -> None:
    value = clean("Analyst student@example.org +91 9876543210 https://example.com CV")
    assert value.split() == ["Analyst", "CV"]
