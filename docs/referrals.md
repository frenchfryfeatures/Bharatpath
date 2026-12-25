# Personal referrals and rewards

A candidate shares a personal invite from **Profile → Refer & Earn**. The gift in the header opens **Rewards**. Referral points have their own ledger. They do not affect the BharatPath Score, streak points or access to a plan.

## Rollout

1. Set `REFERRAL_WEB_ORIGIN` to the HTTPS origin serving the student signup page in each environment. The default is `https://bharatpath.com`. Check that the origin is in the API CORS configuration. The local example uses port 3000.
2. Apply `alembic upgrade head` from the backend with the migrator role before rolling out the API and workers. The merge revision `0056_merge_referrals_interviews` combines `0055_interview_language` and `0052_referrals`. Databases on either branch can upgrade directly. The referral revision uses the existing pgcrypto extension. It backfills candidate codes and creates a trigger for new candidates. Schedule the backfill away from peak signups on a large installation. Downgrading drops referral data.
3. Deploy the API and billing worker together. Payment callbacks must reach the existing verified settlement flow. Keep the existing outbox relay and callback workers running.
4. Publish the web frontend and build the Expo app with its updated lockfile. The clipboard dependency needs a native build. The QR and share actions use the same HTTPS invite. Mobile web offers a handoff to the installed app using the existing `bharatpath` scheme. A new installation can use the code manually.
5. In **Admin → Analytics → Referrals** (`/admin/analytics?tab=referrals`), check the award amount and test an invite against the intended environment.

## Attribution and settlement

- College referral credentials still require college consent. Personal invites use a separate `BP-` prefix and the same readable alphabet. Entering one of each is supported.
- A landing calls `POST /api/v1/auth/referrals` with a click and the five UTM values. Submitting the signup form calls it with a start. The IP-limited endpoint returns a random journey ID without revealing the owner. A typed invite can start without a click.
- The browser stores the journey in session storage and the app uses AsyncStorage. A start is associated locally with the signup email through Cognito confirmation. The server accepts a journey started within 30 days on the authenticated `POST /api/v1/auth/referrals/complete` only in the transaction that creates the candidate. A returning account, including a previously provisioned account, cannot claim a referral. An expired or already consumed invite cannot block login.
- Billing records the first verified, positive personal payment in `referral_rewards` in the same transaction that grants the purchase. The unique payer and payment constraints protect concurrent purchases and callback retries. Free checkouts, failed payments, and organisation purchases earn nothing. If the first payment settles with awards paused or the referrer suspended, that paid conversion earns zero and a later payment cannot earn again.
- The initial award is 100 points. The audited `PUT /api/v1/admin/referrals/settings` requires `referrals.configure` and accepts an integer from 0 to 1,000,000. Zero pauses awards. Settings are versioned in `config_values` under `referrals.points_per_payment`. Existing balances are unchanged.
- `GET /api/v1/candidate/referrals` returns the caller's invite, totals and 20 history entries per page. History uses anonymous reference numbers. Erasure removes codes and tracking for either participant. The payment-linked ledger preserves awarded balances.

## Reading analytics

`GET /api/v1/admin/analytics/referrals` uses the existing audited `analytics.view` access path. Names are available only with `candidates.view`. History can be searched by personal code or visible name. Date filters use inclusive IST days, default to 30 days, and allow up to 366 days.

The headline counts, trends and top 50 breakdowns use the event date. Paid referrals count one first payment per friend. Reward-eligible referrals are the subset awarded positive points. Subscription and purchase counts include subsequent successful transactions. The funnel follows the people who opened links in the selected period through their eventual first payment. Its conversion rate excludes manual entries and is undefined when there were no clicks. History lists registrations or first payments in the selected period with their current status.

## Verification

Run `pytest tests/integration/test_referrals.py` with the local test database and Redis configured. The suite exercises signed stub callbacks, a failed payment followed by a successful one, duplicate delivery, concurrent purchases, a fully discounted plan, configuration changes, and the admin report. Both clients include invite persistence and share-action tests in their normal test suites.
