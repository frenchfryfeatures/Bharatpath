# BharatPath job ranking rollout

## First release for up to 100 students

Deploy the backend first. Ship the web and mobile builds through their existing release channels after the backend passes smoke tests. Older clients can still read results, but they cannot acknowledge visibility. No model endpoint, GPU, separate vector service, automatic model training or new AWS resource is provisioned.

The existing `deploy/ship.sh` packages the backend working tree, including uncommitted changes. Ship a reviewed release checkout to UAT and then promote the same revision to production. Keep the two hosts, database URLs, Redis instances, API keys and data exports separate. Confirm each host has its own environment file and database backup.

```bash
bash deploy/ship.sh "$UAT_HOST"
# After UAT acceptance, on the same revision
bash deploy/ship.sh "$PROD_HOST"
```

On each host, Compose runs Alembic, the ranking preflight and existing seeders through the migration service before API, worker and Beat startup. The migration adds two tables, candidate isolation and privacy erasure. The preflight checks worker read access and tests the vector operator when requested. Keep exactly one Beat instance. The five-minute maintenance job uses a database lock to prevent overlapping sweeps.

The following settings can be specified in `/opt/bharatpath/.env`. The first three values are the Compose defaults. Local development outside Compose defaults to the legacy engine with telemetry disabled.

```dotenv
JOB_RANKING_V2=true
JOB_RANKING_EVENTS=true
JOB_SEMANTIC_SEARCH=false
JOB_PROFILE_FLOOR=55
JOB_SIMILAR_FLOOR=50
JOB_CHAT_FLOOR=50
```

The existing versioned `jobs.match_weights` and `assistant.match_threshold` settings take precedence over defaults for custom configurations. The original version-one seed gets V2 defaults. Profile weights are skills 25, role 25, experience 15, responsibilities 10, location 10, salary 5, education 4, industry 3 and job type 3. Preferred roles further adjust profile fit. Explicit deadline and newest sorts bypass relevance order.

| Surface | Policy |
| --- | --- |
| Browse | Profile 65%, behavior 15%, freshness and completeness 10% each |
| Search | Intent 45%, profile 30%, conditions 10%, behavior, freshness and completeness 5% each |
| Profile | Profile 80%, freshness 10%, history and completeness 5% each |
| Similar to applied | Recent applications 60%, profile 25%, freshness 10%, completeness 5% |
| Job details | Related listing 70%, profile 30% |
| Chat search | Intent 50%, profile 30%, behavior 10%, freshness and completeness 5% each |

Missing components are omitted and remaining weights are normalized. Eligibility takes precedence for relevance sorting. Imported listings compete in the mixed feed and lead to the company site. Only native jobs enter application, recommendation and assistant flows. Ranking reads the filtered inventory on each request. Measure latency and memory with the real catalog in UAT, including deep pages and students with long histories. Offset pagination can shift when inventory or preferences change.

## Verify each deployment

Run on the target host in `/opt/bharatpath`.

```bash
dc() { docker compose -f docker-compose.prod.yml "$@"; }
dc ps -a
dc logs --tail=40 migrate
dc exec -T api python -m alembic current
dc exec -T worker celery -A app.worker inspect registered | grep jobs.maintain_index
dc logs --since=15m worker | grep jobs.maintain_index
dc exec -T worker python scripts/ranking_data.py
# After seven days, review attributed native outcomes
dc exec -T worker python scripts/ranking_data.py --outcomes
```

1. Verify migration exit code zero and revision `0045_job_ranking` or a successor. Check the worker executes the sweep. Use test students only in UAT.
2. Compare page totals with count, including a job outside the newest 300. Check verified versus eligible filters, skill aliases, salary periods, deadline expiry, application status and sort continuity.
3. Exercise profile recommendations, similar applications, job details and chat on each client. Confirm no hidden or ineligible recommendations and no imported job in a native application flow.
4. Scroll past some results and pause on others. Open a card twice, save and apply. Check the report counts delivered, visible, opened and dismissed separately. A receipt is counted once for each action. Confirm that hiding an employer only affects the current account, then reset.
5. Compare error rate, p95 latency, worker queue time, CPU and database capacity with the previous release. Hold promotion if results are inconsistent, failures increase or response times exceed the existing service targets.

## Optional semantic release

For the small initial cohort, start with event collection and review UAT relevance and latency before switching on embeddings. Verify the target PostgreSQL installation offers pgvector. For an existing RDS database, have its authorized database owner run `CREATE EXTENSION IF NOT EXISTS vector;` in the application database if the migrator lacks extension privileges. A plain Postgres container without the extension binaries cannot enable it.

Set `JOB_SEMANTIC_SEARCH=true` with an environment-specific `OPENAI_API_KEY` and redeploy UAT first. The preflight attempts extension creation if missing and fails if the operator or key setting is unavailable. It does not validate the provider account or balance. Check the first successful worker run before evaluating results. Changed public listings are embedded in batches of 32 every five minutes using text-embedding-3-small with 768 dimensions. Requests use exact cosine retrieval over the text-stored vectors cast to pgvector. This is a linear scan. Check growth before scaling the inventory.

Embedding requests include selected public listing text, search text or profile role words and skills. Common contact patterns are stripped. Review the provider and privacy settings before enabling this export. Query vectors are cached by hash in Redis for one day. No resume document is sent by this feature. Runtime provider failures fall back to lexical scoring. Revert the flag and redeploy to stop embedding calls.

## Offline learning

The report covers 30 days. Receipts expire after 90 days. Reset removes previous receipts and preserves a cutoff marker so existing applications and saves cannot recreate old behavior. Applications and bookmarks themselves stay intact. Erasure includes the ranking records. Treat exports as sensitive even though they omit names, queries, raw text, candidate IDs, employer IDs and listing IDs.

On an access-controlled analysis machine, install LightGBM in an isolated environment. Stream production data only with approval. Keep UAT exercises separate. The following example assumes an authorized SSH account with Docker access.

```bash
python -m venv .rank-env
.rank-env/bin/python -m pip install lightgbm==4.6.0
set -o pipefail
ssh "ec2-user@$UAT_HOST" 'cd /opt/bharatpath && docker compose -f docker-compose.prod.yml exec -T worker python scripts/ranking_data.py --export' | .rank-env/bin/python backend/scripts/train_job_ranker.py
```

Only acknowledged native results in batches at least seven days old are exported. The last impression before a save or application gets credit within seven days. Labels range from 0 for no action or negative feedback through 1 open, 2 retained save, 3 application, 4 shortlist, 5 interview and 6 hire. Outcomes later than the observation window are missed. External conversions are unknown. Position is available for bias review and excluded from training.

The experiment requires at least 100 batches with differing outcomes. It reserves later batches for evaluation and leaves a seven-day gap. It reports NDCG@10 against served order. An optional new output path saves a local model. No deployment loads it. Compare by surface, position and cohort, check sparse and new profiles and validate against a prospective holdout before any future serving decision. A successful experiment alone is insufficient for promotion.

## Rollback

Set `JOB_SEMANTIC_SEARCH=false` for provider issues, `JOB_RANKING_EVENTS=false` to stop issuing and acknowledging receipts, or all three switches to false to restore legacy feed, profile and chat ranking. The new job-detail related endpoint remains available for updated clients. Run `dc up -d --remove-orphans` and verify the environment and services. Keep the additive migration in place. Downgrading drops the collected records. If a previous API build must be restored, coordinate client rollback for the new routes.
