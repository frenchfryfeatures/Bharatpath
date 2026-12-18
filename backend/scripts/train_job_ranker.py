"""Offline experiment only. Reads ranking_data.py --export JSONL from stdin."""

import json
import sys
from itertools import groupby
from math import log2

FEATURES = (
    "profile",
    "history",
    "applied",
    "related",
    "intent",
    "fresh",
    "quality",
    "conditions",
    "semantic",
)


def matrix(groups):
    x, y, sizes = [], [], []
    for group in groups:
        sizes.append(len(group))
        for row in group:
            x.append([row["features"].get(key, -1) for key in FEATURES])
            y.append(row["label"])
    return x, y, sizes


def ndcg(labels):
    def dcg(values):
        return sum((2**v - 1) / log2(i + 2) for i, v in enumerate(values[:10]))

    return dcg(labels) / dcg(sorted(labels, reverse=True))


def main():
    groups = []
    for _, rows in groupby(map(json.loads, sys.stdin), lambda row: row["group_id"]):
        group = list(rows)
        if len({row["label"] for row in group}) > 1:
            groups.append(group)
    if len(groups) < 100:
        raise SystemExit("Need at least 100 groups with differing outcomes for an exploratory run.")
    # Split by time, with a seven-day gap so labels finish before validation begins.
    from datetime import date, timedelta

    split = date.fromisoformat(groups[len(groups) * 4 // 5][0]["day"])
    train = [g for g in groups if date.fromisoformat(g[0]["day"]) < split - timedelta(days=7)]
    test = [g for g in groups if date.fromisoformat(g[0]["day"]) >= split]
    if len(train) < 50 or len(test) < 10:
        raise SystemExit("Insufficient history for a time-separated evaluation.")
    import lightgbm as lgb
    import numpy as np

    x, y, sizes = matrix(train)
    data = lgb.Dataset(
        np.asarray(x, dtype=float), label=y, group=sizes, feature_name=list(FEATURES)
    )
    model = lgb.train(
        {"objective": "lambdarank", "num_leaves": 7, "seed": 42, "num_threads": 2, "verbosity": -1},
        data,
        num_boost_round=50,
    )
    scores = []
    for group in test:
        x, y, _ = matrix([group])
        ordered = [
            label
            for _, label in sorted(
                zip(model.predict(np.asarray(x, dtype=float), num_threads=2), y, strict=True),
                key=lambda pair: pair[0],
                reverse=True,
            )
        ]
        scores.append((ndcg(y), ndcg(ordered)))
    print(
        json.dumps(
            {
                "train": len(train),
                "test": len(test),
                "served_ndcg10": sum(v[0] for v in scores) / len(scores),
                "model_ndcg10": sum(v[1] for v in scores) / len(scores),
            }
        )
    )
    if len(sys.argv) == 2:
        with open(sys.argv[1], "x", encoding="utf8") as out:
            out.write(model.model_to_string())


if __name__ == "__main__":
    main()
