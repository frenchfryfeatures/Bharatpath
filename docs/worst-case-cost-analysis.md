# BharatPath — End-to-End Worst-Case Cost Analysis

**Prepared:** 17 December 2026  
**Target LLM:** OpenAI `gpt-6-luna` (Standard tier; replacing currently deployed `gpt-5.4-mini-2026-03-17`)  
**Speech Provider:** Sarvam AI (`saaras:v3` STT Batch + `bulbul:v3` / `bulbul:v4-flash` TTS)  
**Cloud & Hosting:** AWS `ap-south-1` (Mumbai, Account `335345888157`) + Vercel (`bharatpath` Next.js frontend)  
**Exchange Rate & Tax Basis:** `₹90 / USD` (matching `docs/voice-interview-costs-and-asr.md`); India GST `18%` noted explicitly where billed (Sarvam credits & AWS India).

---

## 1. Executive Summary

This document establishes **empirically tested, worst-case end-to-end costs** for every BharatPath module (all 31 backend modules, AWS infrastructure & bandwidth, Vercel hosting, and all third-party APIs). All figures are backed by:

1. **Live AWS Cost Explorer, CloudWatch, RDS, S3, SES, and Budgets telemetry** pulled from Account `335345888157` (Oct–Dec 2026).
2. **Live OpenAI Organization Costs & Usage logs** (last 90 days across 1,044 API requests).
3. **Live Sarvam AI Dashboard telemetry** (`BharatPath's Organisation`, all-time & 30-day metered spend, active PAYG rates, and rate limits).
4. **12 live worst-case API benchmark runs** executed directly against BharatPath's production prompts, strict JSON schemas, and maximum code-enforced limits using **`gpt-6-luna`**, **Sarvam `bulbul:v3`**, and **Sarvam `saaras:v3`**, plus an AWS Textract subscription probe.

### Headline Findings

| Metric | Current / Measured Value | Worst-Case Impact & Takeaway |
|---|---:|---|
| **Current AWS Fixed Baseline (Prod + UAT)** | **\$84.54 / mo** (₹7,609 / mo) | ~\$42.27/mo per env (`t3.small` + `db.t4g.micro` + EBS + EIP + Secrets). Currently covered by AWS Free Plan credits — **upgrade to Paid plan urgently** before credits expire. |
| **Current AWS Internet Egress Bandwidth** | **0.97 GB / 30d** (Prod 0.39 GB + UAT 0.58 GB) | **\$0.00/mo** today (inside AWS's 100 GB/mo free tier). Beyond 100 GB/mo: **\$0.1093/GB (₹9.84/GB)** in `ap-south-1`. |
| **OpenAI Switch (`gpt-5.4-mini` → `gpt-6-luna`)** | **88.2% cheaper** (8.5× reduction) | Replaying 90d historical tokens drops cost from **\$5.56 → \$0.65**. OpenAI bills `gpt-6-luna` cache writes at **\$0.125/1M** (observed in live org billing), standard input at **\$0.10/1M**, cached input at **\$0.01/1M**, output at **\$0.50/1M**. |
| **Worst-Case Mock Interview (1 Session, 6Q, 12.5m Audio)** | **₹13.91 ex-GST / ₹16.31 incl. GST** (\$0.181) | **96.4% is Sarvam AI** (TTS ₹8.50 + STT ₹7.23 incl. GST); OpenAI `gpt-6-luna` is only **₹0.45** (2.8%). Switching TTS to `bulbul:v4-flash` drops session worst case to **₹13.48 incl. GST**. Margin on ₹349 price is **~95%**. |
| **Worst-Case Power Candidate / Month (excl. Interviews)** | **₹25.10 / mo** (no Textract) / **₹38.60 / mo** (10× 10p Textract) | Healthy against direct Candidate plan (**₹126.27 net/mo**), but **exceeds** College 1,000-seat yield (**₹31.67 net/seat/mo**) if unthrottled Textract + 200+ chat turns are used. |
| **#1 Uncapped Cost Risk in Codebase** | **S3-hosted course video (`MAX_VIDEO_BYTES = 2 GB`)** | Direct S3 presigned GET streaming = **₹19.67 per 2 GB video watch** (₹19,674 per 1,000 watches). Keep videos on YouTube (`₹0`) or front with CloudFront + compressed bitrates. |
| **#2 Uncapped Cost Risk in Codebase** | **`RATE_LIMIT_GLOBAL_ENABLED=false` & no per-user AI quotas** | Assistant chat, resume structuring, resume comparison, and unauthenticated onboarding `preview` have no daily/monthly caps. Enable global + per-route rate limits before scaling. |

---

## 2. Live Baseline Telemetry (Connected Sources — Dec 17, 2026)

### 2.1 AWS Live Spend & Infrastructure (Account `335345888157`, `ap-south-1`)

Pulled from AWS Cost Explorer (`RECORD_TYPE=Usage`, gross before credits) and AWS Budgets:

| AWS Service | Oct 2026 (Prod only) | Nov 2026 (UAT added Nov 19) | Dec 1–17, 2026 (16d, Prod + UAT) | Annualized Monthly (Prod + UAT) |
|---|---:|---:|---:|---:|
| **Amazon RDS** (`db.t4g.micro` ×2 + 20 GB gp3 ×2) | \$17.95 | \$24.80 | \$18.54 | ~\$36.10 |
| **Amazon EC2 Compute** (`t3.small` ×2) | \$16.40 | \$22.55 | \$16.91 | ~\$32.90 |
| **Amazon VPC** (Public IPv4 / Elastic IP ×2) | \$3.66 | \$5.03 | \$3.79 | ~\$7.38 |
| **EC2 - Other** (EBS gp3: 30 GB root + 5 GB data ×2) | \$3.14 | \$4.46 | \$3.24 | ~\$6.30 |
| **AWS Secrets Manager** (RDS + app secrets) | \$0.79 | \$1.12 | \$0.82 | ~\$1.60 |
| **Amazon S3** (15 buckets total across Prod/UAT/tfstate) | \$0.0054 | \$0.0026 | \$0.0013 | ~\$0.003 |
| **AWS Data Transfer** (Internet Egress) | \$0.00 | \$0.00 | \$0.00 | \$0.00 *(under 100 GB free)* |
| **Amazon SES** (Sandbox: 200/day max, 1/s) | \$0.0002 | \$0.00 | \$0.00 | ~\$0.00 |
| **Misc** (Bedrock / Payment Cryptography tests) | \$0.00 | \$0.00 | \$0.0010 | ~\$0.00 |
| **Gross Monthly Total** | **\$41.95** | **\$57.97** | **\$43.29** *(AWS Forecast: **\$84.54**)* | **~\$84.54 / mo (₹7,609)** |
| **Net Cash Billed (after AWS Credits)** | **\$0.00** | **\$0.00** | **\$0.00** | **\$84.54/mo once credits end** |

> **Operational Alerts from Live AWS Probes:**
> - **Textract & GuardDuty blocked:** Live probes returned `SubscriptionRequiredException` on both services (AWS Free Plan restriction). Textract OCR fallback (`RESUME_TEXTRACT_FALLBACK_ENABLED=true`) currently fails over to `resume_ocr_unavailable` on scanned PDFs until the account upgrades to Paid.
> - **SES in Sandbox:** `Max24HourSend = 200`, `MaxSendRate = 1/sec`. UAT Postgres recorded **55 failed emails** due to unverified recipient addresses. Request SES Production access before launch.

### 2.2 AWS Bandwidth & Resource Utilization (CloudWatch 30-Day Averages)

| Resource | 30-Day Network In | 30-Day Network Out | Avg / Day Out | Peak / Day Out | CPU Avg / Peak | Storage Used |
|---|---:|---:|---:|---:|---:|---|
| **Prod EC2** (`i-0db934ff687bc37f0`, `t3.small`) | 0.543 GB | **0.395 GB** | 13.0 MB | 16.3 MB | 1.19% / 2.94% | 30 GB + 5 GB EBS |
| **UAT EC2** (`i-041634bdb9cd56f81`, `t3.small`) | 1.943 GB | **0.576 GB** | 19.7 MB | 35.1 MB | 1.13% / 47.6% | 7.5 GB / 30 GB root; 146 MB / 5 GB data |
| **Prod RDS** (`bharatpath-dev`, `db.t4g.micro`) | ~3.87 GB *(VPC)* | ~29.51 GB *(VPC)* | — | — | 3.93% / 4.75% | ~2.96 GB / 20 GB (17.04 GB free; max 17 conns) |
| **UAT RDS** (`bharatpath-uat`, `db.t4g.micro`) | ~4.04 GB *(VPC)* | ~29.72 GB *(VPC)* | — | — | 3.89% / 4.43% | ~2.95 GB / 20 GB (DB size 26 MB; max 18 conns) |

**Live S3 Storage Footprint (Prod + UAT):**
- `resumes`: Prod 127 objects (**14.66 MB**, avg **115 KB/CV**) | UAT 16 objects (**1.50 MB**, avg **93.5 KB/CV**)
- `interview-audio`: Prod 221 objects (**15.41 MB**, avg **69.7 KB/file**) | UAT 29 objects (**1.98 MB**, avg **68.2 KB/file**)
- `kyb-documents`: Prod 12 objects (**2.05 MB**, avg **170 KB/doc**) | UAT 3 objects (**186 KB**)
- `profile-images`: Prod 8 objects (**195 KB**, avg **24.3 KB/img**) | UAT 3 objects (**91 KB**)
- `course-media`: Prod 0 | UAT 1 object (**1.13 MB**)
- `exports` & `audit-archive`: 0 objects in both environments.

**AWS Bandwidth Pricing Rules (`ap-south-1`, Mumbai):**
- **Inbound to EC2/S3/RDS:** **\$0.00 / GB** (always free).
- **Same-AZ EC2 ↔ RDS and EC2 ↔ S3 (`ap-south-1`):** **\$0.00 / GB** (free within same region/AZ).
- **Internet Egress (EC2 + S3 combined):** First **100 GB / month free** across the AWS account; thereafter **\$0.1093 / GB (₹9.84 / GB)** up to 10 TB/month.

### 2.3 OpenAI Live Organization Usage & Billing (Last 90 Days)

Pulled via OpenAI Admin API (`/v1/organization/costs` & `/v1/organization/usage/completions`):
- **Total 90-day spend:** **\$5.4508** (Sep: \$0.486, Oct: \$3.868, Nov: \$0.875, Dec 1–17: \$0.221).
- **Primary model used (`gpt-5.4-mini-2026-03-17`):** 1,025 requests | 1,585,336 input tokens (253,824 cached) | 971,200 output tokens | avg **1,547 in / 948 out** | **\$5.388** (81.1% from output tokens at \$4.50/1M).
- **Live `gpt-6-luna` billing verification (6 prior calls in org logs):** Confirmed exact OpenAI billing rates:
  - **Uncached Input (Standard):** **\$0.10 / 1M tokens**
  - **Prompt Cache Write (30m, billed automatically on prefix cache writes):** **\$0.125 / 1M tokens**
  - **Cached Input Read:** **\$0.01 / 1M tokens**
  - **Output (includes reasoning tokens):** **\$0.50 / 1M tokens**
  *(All worst-case calculations below conservatively apply **\$0.125/1M** to 100% of input tokens and **\$0.50/1M** to 100% of output+reasoning tokens, assuming 0% cache hits.)*

### 2.4 Sarvam AI Live Dashboard Telemetry (`BharatPath's Organisation`)

Pulled live from `indus.sarvam.ai` on 17 Dec 2026:
- **Plan:** Pay As You Go (`starter`), **₹0/month** base commitment.
- **Credit Balance:** **₹527.27** remaining (₹100 starter + ₹500 purchased 18 Sep 2026 for ₹590 incl. 18% GST).
- **All-Time Usage (Sep 18 – Dec 17, 2026):** **₹72.72** excl. GST (**₹85.81** incl. 18% GST) across 404 calls:
  - `bulbul:v3` TTS: 110 calls, 11,749 chars → **₹35.25** (**₹3.00 / 1K chars** excl. GST; **₹3.54 / 1K** incl. GST)
  - `bulbul:v4-flash` TTS: 63 calls, 10,271 chars → **₹20.54** (**₹2.00 / 1K chars** excl. GST; **₹2.36 / 1K** incl. GST)
  - `saaras:v3` STT Batch: 231 calls, 34.34 mins (avg 8.9s/call) → **₹16.93** (**₹0.49 / min** excl. GST; **₹0.578 / min** incl. GST)
- **Active PAYG Rate Limits:** STT Batch 20 provisioned / 50 burst (8,000 RPM); TTS `bulbul:v3` / `v4-flash` 30 provisioned / 50 burst (20,000 RPM).

### 2.5 Vercel Frontend Hosting

- Connected project `bharatpath` (`bharatpath-chi.vercel.app`, Next.js 16) on team `fff-c1a1`.
- **Current spend:** **\$0.00 / mo** (no paid billing charges in Nov–Dec 2026; Web Analytics off).
- **Production upgrade note:** Once commercially launched with team members/commercial traffic, budget **\$20 / seat / month** (Vercel Pro, includes 1 TB Fast Data Transfer).

---

## 3. Live Worst-Case API Benchmark Results (`gpt-6-luna` & Sarvam AI)

All 12 tests below were executed live on 17 Dec 2026 using BharatPath's **exact production prompts, strict JSON schemas, reasoning efforts, and code-enforced input limits** (zero database/S3 writes).

### 3.1 OpenAI `gpt-6-luna` Live Worst-Case Measurements

| Test ID | Module & Scenario | Code Input Limit | Effort / Cap | Measured Input Tokens | Measured Output (Reasoning) | Latency | Cost (Std \$0.10) | Cost (CW \$0.125) | Cost (INR @ ₹90) |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| **1A** | `resume.structuring` — Max PDF/DOCX upload | 30,000 chars | low / 16k | 7,788 | 1,712 (295) | 11.8s | \$0.001635 | \$0.001829 | ₹0.165 |
| **1B** | `resume.structuring` — Max paste CV | 60,000 chars | low / 16k | 14,528 | 2,036 (220) | 12.6s | \$0.002377 | \$0.002714 | ₹0.244 |
| **1C** | `resume.structuring` — Max-cardinality 40 distinct roles, 100 skills | 40 roles / 150 skills | low / 16k | 5,731 | **8,591** (71) | 43.8s | \$0.004775 | \$0.004892 | **₹0.440** |
| **2A** | `scoring.extractor` — Max PDF/DOCX upload | 30,000 chars | med / 16k | 7,820 | 2,987 (1,204) | 17.7s | \$0.002276 | \$0.002471 | ₹0.222 |
| **2B** | `scoring.extractor` — Max paste CV | 60,000 chars | med / 16k | 14,560 | 2,761 (1,004) | 17.1s | \$0.002742 | \$0.003080 | ₹0.277 |
| **2C** | `scoring.extractor` — Max-cardinality 40 distinct roles, 100 skills | 40 roles / 100 skills | med / 16k | 5,764 | **5,043** (761) | 27.0s | \$0.003004 | \$0.003122 | **₹0.281** |
| **3A** | `candidate.extraction` — Onboarding prefill (max upload) | 30,000 chars | low / 7k | 7,407 | 717 (229) | 7.0s | \$0.001099 | \$0.001284 | ₹0.116 |
| **3B** | `candidate.extraction` — Onboarding prefill (max paste) | 60,000 chars | low / 7k | 14,147 | 506 (172) | 4.2s | \$0.001668 | \$0.002021 | ₹0.182 |
| **4** | `resume.comparison` — AI comparison (2 × 14k max) | 28,000 chars | low / 1.4k | 7,295 | 110 (0) | 1.8s | \$0.000785 | \$0.000967 | ₹0.087 |
| **5A** | `interview.questioner` — Q1 opening (max 12k CV + 18 prior Qs) | 12k CV + prior Qs | low / 4k | 3,732 | 79 (0) | 1.3s | \$0.000413 | \$0.000506 | ₹0.046 |
| **5B** | `interview.questioner` — Q6 final (max 12k CV + 18 prior Qs + 5× 2m answers) | ~30k chars | low / 4k | 6,446 | 83 (0) | 1.6s | \$0.000686 | \$0.000847 | ₹0.076 |
| **6** | `interview.evaluator` — Full 6Q session (6 × max 2m transcripts) | ~20.5k chars | med / 16k | 4,231 | 877 (412) | 7.7s | \$0.000862 | \$0.000967 | ₹0.087 |
| **7** | `assistant.planner` — Max turn (12 turns/6k hist + 5 max jobs + 1k msg) | ~12.6k chars | low / 3k | 3,951 | 389 (212) | 3.3s | \$0.000590 | \$0.000688 | ₹0.062 |

> **Composite Worst-Case Synthesis (60k max input + 40-role max output):** Combining the maximum measured input tokens (`14,528` / `14,560`) with the maximum measured 40-role non-repeating output tokens (`8,591` / `5,043`) gives our realistic worst-case ceiling:
> - **Resume Structuring (60k + 40 roles):** `14,528 in + 8,591 out` = **\$0.00611 (₹0.550)** *(absolute `max_output_tokens=16k` ceiling: **\$0.00982 / ₹0.883**)*.
> - **Scoring Extraction (60k + 40 roles):** `14,560 in + 5,043 out` = **\$0.00434 (₹0.391)** per attempt *(with `MAX_ATTEMPTS=2` retry: **\$0.00868 / ₹0.781**; absolute 2×16k ceiling: **\$0.01964 / ₹1.768**)*.

### 3.2 Sarvam AI Live Worst-Case Measurements

| Test ID | Service & Model | Input Tested | Output Measured | Latency | Unit Rate (PAYG) | Worst-Case Cost (Ex-GST / Incl. 18% GST) |
|---|---|---|---|---:|---|---|
| **8** | `interview.speech` — Sarvam TTS (`bulbul:v3`, speaker `shubh`) | 387 chars (hard cap `MAX_PROMPT_CHARS = 400`) | 290.9 KB MP3 (~24s audio) | 2.39s | ₹3.00 / 1K chars (`bulbul:v3`) | Per Q (400 chars): **₹1.20 / ₹1.42**  \|  6Q Session (2,400 chars): **₹7.20 / ₹8.50** |
| **8 (alt)** | Sarvam TTS (`bulbul:v4-flash` option) | 400 chars × 6 questions = 2,400 chars | MP3 | — | ₹2.00 / 1K chars | 6Q Session: **₹4.80 / ₹5.66** *(saves ₹2.83/session)* |
| **9** | `interview.transcribe` — Sarvam STT Batch (`saaras:v3`, `codemix`) | 1.45 MB audio (~120s speech; code hard cap `MAX_ANSWER_MS = 125s`, `MAX_ANSWER_BYTES = 2 MB`) | 1,939-char transcript (`en-IN`) | 9.05s | ₹0.49 / min | Per Answer (125s): **₹1.02 / ₹1.20**  \|  6Q Session (12.5 min): **₹6.13 / ₹7.23** |

---

## 4. End-to-End Worst-Case Cost Breakdown — All 31 Backend Modules

### 4.1 Modules With Third-Party APIs or Direct Variable AWS Costs

| # | Module | External / Paid Services | Code-Enforced Max Limits | Realistic Worst-Case Cost / Unit (incl. AWS Bandwidth) | Hard-Cap / Retry Ceiling / Unit | Monthly Limit / Abuse Guard |
|---:|---|---|---|---|---|---|
| **1** | **`interview`** | OpenAI (`gpt-6-luna`: 6Q gen + 1 eval), Sarvam TTS (`bulbul:v3`), Sarvam STT (`saaras:v3`), AWS S3 + Egress | 6 questions/session; `400 chars`/Q; `125s` & `2 MB`/answer (`12.5 min`, `12 MB` audio + `1.75 MB` TTS); `MAX_DRAFT_ATTEMPTS=3`; `MAX_RESUME_CHARS_FOR_QUESTIONS=12,000` | **₹13.91 ex-GST / ₹16.31 incl. GST** (\$0.181) per completed session *(Breakdown: OpenAI ₹0.45, Sarvam TTS ₹8.50, Sarvam STT ₹7.23, S3/Egress ₹0.13)* | **₹17.04 incl. GST** (if all 6 Qs hit 3× draft retries) / **₹17.72** (if eval also hits 16k output cap) | Paid per session (**₹349** placeholder); TTS cached in S3; STT idempotent (never billed twice) |
| **2** | **`resume`** | OpenAI (`gpt-6-luna`: structuring & comparison), AWS Textract (OCR fallback), AWS S3 + Egress | Upload: `10 MB`, `10 pages`, `30,000 chars`; Paste: `60,000 chars`; Comparison: `2 × 14,000 = 28,000 chars`; Structuring: `max_output=16k`; Comparison: `max_output=1.4k` | **Upload/Paste Structuring:** ₹0.47 (30k) – **₹0.55** (60k) + S3/Egress ₹0.10 = **₹0.65**<br>**Scanned PDF Textract (10p):** **+₹1.35** (\$0.015) *(blocked on Free Plan today)*<br>**AI Comparison:** **₹0.087** | Structuring hard cap: **₹0.88**<br>Comparison hard cap: **₹0.15**<br>With 10p Textract + 10 MB S3 egress: **₹2.33** | **NONE on uploads, pastes, edits, or comparisons!** Only *confirming for score* is capped at 10/mo. **Add per-day caps.** |
| **3** | **`scoring`** | OpenAI (`gpt-6-luna` Layer 1 extraction; Bedrock optional unused) | Input: up to `30k` (upload) / `60k` (paste); `reasoning=medium`; `max_output=16k`; `MAX_ATTEMPTS=2` | **₹0.315** (30k) – **₹0.391** (60k) per score update<br>**10/month max:** **₹3.91 / mo** | With `MAX_ATTEMPTS=2`: **₹0.781** (realistic) / **₹1.768** (2×16k cap)<br>**10/mo max retry:** **₹7.81 – ₹17.68** | **Capped at 10 score updates / subscription month** (`resume_score_usage`) |
| **4** | **`candidate`** | OpenAI (`gpt-6-luna` onboarding career prefill via `extract_career`) | Input: up to `30k` (upload) / `60k` (paste); `reasoning=low`; `max_output=7k` | **₹0.116** (30k) – **₹0.191** (60k) per onboarding prefill | Hard cap (`7k` out): **₹0.474** | **Unauthenticated `/preview` has no dedicated quota** while `RATE_LIMIT_GLOBAL_ENABLED=false`! **Lock down IP limit.** |
| **5** | **`assistant`** | OpenAI (`gpt-6-luna` job-search planner) | `MAX_MESSAGE_CHARS=1,000`; `MAX_HISTORY_TURNS=12` (`6,000 chars`); `5` jobs × `700 chars`; `max_output=3k`; `MAX_PLAN_ATTEMPTS=2` | **₹0.062 / message** (\$0.00069)<br>• 50 turns/mo: **₹3.10**<br>• 200 turns/mo: **₹12.40**<br>• 500 turns/mo: **₹30.98** | With `MAX_PLAN_ATTEMPTS=2`: **₹0.124 / msg**<br>At `3k` output cap × 2: **₹0.359 / msg** | **No daily/monthly chat cap!** Only global 300 req/min/user (currently OFF). **Add 50–100 turns/mo cap.** |
| **6** | **`courses`** | YouTube embeds (`₹0`) OR AWS S3 (`bharatpath-course-media`) + S3 Egress | `MAX_VIDEO_BYTES = 2 GB` / lesson; `MAX_LESSON_SECONDS = 4 hrs`; 24 lessons currently | **YouTube lesson:** **₹0.00**<br>**S3-hosted 2 GB video:** Storage **₹4.50/mo**, **Egress ₹19.67 per single full watch** (after 100 GB free) | 1,000 students watching 1× 2 GB S3 lesson = **₹19,674** egress; watching 24× 2 GB S3 lessons = **₹4,72,176**! | **Enforce YouTube-only** or cap S3 video size / add CloudFront CDN. |
| **7** | **`notifications`** | Amazon SES (`ap-south-1`), Expo Push (`exp.host`), Twilio SMS (disabled) | 21 event types; up to 3 profile nudges; 1 daily streak push/day; SES \$0.10/1K emails; Expo Push \$0; Twilio ~₹2.70–₹4.50/SMS when enabled | **SES Email:** **₹0.009 / email** (100 emails/mo = **₹0.90**)<br>**Expo Push:** **₹0.00**<br>**Twilio SMS (current):** **₹0.00** | **If Twilio SMS enabled later:** 30 SMS/user/mo = **₹81–₹135 / user / mo** *(would destroy unit margins if not tightly restricted!)* | SES currently sandboxed at 200/day; SMS deliberately OFF until DLT + budget decision. |
| **8** | **`identity`** | AWS Cognito (2 pools: Candidate + Business) | Essentials tier: **10,000 MAU free/account**, then **\$0.015/MAU**; optional TOTP MFA free; email OTP via Cognito (~50/day default, move to SES in prod) | **₹0.00 / MAU** up to 10,000 MAU<br>**₹1.35 / MAU / mo** beyond 10,000 MAU | At 50,000 MAU: **\$600/mo (₹54,000/mo)** | Account-level Cognito tier; switch to **Lite tier (\$0.0055/MAU = ₹0.50/MAU)** if Essentials features aren't required to save 63% above 10k MAU! |
| **9** | **`kyb`** | AWS S3 (`bharatpath-kyb-documents`) + Egress | `MAX_DOCUMENT_BYTES = 10 MB`/doc; typical 3–5 docs per employer/college | 5 × 10 MB = 50 MB stored (**₹0.11/mo**); 2 reviewer downloads = 100 MB egress (**₹0.98**) → **₹1.09 / org** | 10 docs × 10 MB downloaded 5× = **₹4.92 / org** | One-time per employer/college onboarding. |
| **10** | **`profile_images`** | AWS S3 (`bharatpath-profile-images`) + Pillow resize on EC2 | Raw upload `5 MB` (deleted after resize); stored `512×512` (measured avg **24 KB**, worst ~150 KB) | Storage **< ₹0.001/mo**; 100 views/mo @ 150 KB = 15 MB egress (**₹0.15/mo**) | 1,000 views/mo @ 150 KB = **₹1.48/mo** | Very cheap; raw uploads auto-deleted. |
| **11** | **`privacy`** | AWS S3 (`bharatpath-exports`, 48h expiry) + Egress | Full user JSON + files ZIP (1 open request at a time; auto-expired after 48h) | Worst-case 50 MB export downloaded 1× = **₹0.49 / export** | 100 MB export downloaded 3× = **₹2.95** | Max 1 active export per user; auto-purged in 48h. |
| **12** | **`resume_builder`** | Internal `resume-renderer` container (Reactive Resume / Node, **no third-party API**) + S3/API egress | Up to 10 preview pages (base64 PNG @ 110 ppi, ~200 KB/page = ~2 MB) + PDF (~500 KB–2 MB); `RENDER_CONCURRENCY=2`, `mem_limit=768m` | **₹0.00 third-party API**; worst-case 10-page preview + PDF download (~4 MB API egress) = **₹0.039 / render** | 50 renders/user/mo = ~200 MB egress = **₹1.97**; **EC2 RAM/CPU bottleneck** (768 MB cap on 2 GB `t3.small`) | Needs EC2 vertical scale (`t3.medium`+) if concurrent PDF rendering exceeds 2/sec. |
| **13** | **`external_jobs`** | Nightly Celery crawl (`worker-ingest`) of public ATS endpoints (Workday, Greenhouse, Lever, Ashby, etc.) — **no paid API** | Currently 100 sources / 1,019 listings (target 500 sources); `MAX_POSTINGS=25,000`/source; `INGEST_TIMEOUT=4h` | **₹0.00 third-party API**; inbound HTTP free on AWS; outbound request headers ~50–200 MB/mo (**\$0.00**); RDS storage ~10–50 MB | 500 Workday sources initial crawl: ~500 MB inbound (free), ~50 MB outbound (free), ~200 MB RDS storage | Runs 02:30 IST nightly on dedicated 1-concurrency ingest worker. |
| **14** | **`billing`** | Currently `PAYMENTS_PROVIDER=stub` (**₹0.00**); future Razorpay/Cashfree/PayU | Checkout reuse 30m; mandate retry max 3 | **Current:** **₹0.00**<br>**Future Gateway (est.):** ~0%–2% MDR + 18% GST on gateway fee | On ₹149 plan @ 2% + GST: **₹3.52 / txn**<br>On ₹349 interview: **₹8.24 / txn**<br>On ₹4,999 employer plan: **₹118 / txn** | Factor ~2.36% payment gateway fee into launch P&L once D3 gateway is integrated. |

### 4.2 Pure-Database / Compute Modules (17 Modules — ₹0.00 Third-Party API Cost)

All 17 modules below make **zero third-party API calls**. Their only cost is shared EC2/RDS/Redis compute and standard JSON API egress (~2–50 KB per request = ~₹0.0005/request once over the 100 GB AWS free tier):

| Modules | Scope / Notes | Worst-Case Variable Cost Driver |
|---|---|---|
| `access`, `admin`, `analytics`, `applications`, `college`, `discovery`, `education_taxonomy`, `employer`, `engagement`, `government_jobs` (106 static sources), `integrity`, `jobs`, `profile_insights`, `questionnaire`, `subscriptions`, `support`, `taxonomy` | Pure Postgres/Redis/FastAPI CRUD, search, RBAC, audit logs, streaks, taxonomies, and support threads (`MAX_BODY=4,000 chars`, `tabular MAX_BYTES=2 MB`, `ANALYTICS_MAX_DAYS=366`). | **Shared AWS EC2 + RDS + API Egress only.** At worst-case 1,000 API calls/user/month averaging 25 KB JSON response = 25 MB/user/mo (**₹0.25/user/mo** beyond 100 GB free tier). |

---

## 5. End-to-End Unit Economics (Per User / Per Product vs. Revenue)

### 5.1 Mock Interview Unit Economics (Per Completed Session — Worst Case)

| Cost Component | Current Config (`gpt-6-luna` + `bulbul:v3`) | Optimized Config (`gpt-6-luna` + `bulbul:v4-flash`) |
|---|---:|---:|
| OpenAI `gpt-6-luna` — 6× Question Generation (Q1→Q6 max context, 30.5k in / 498 out) | ₹0.366 | ₹0.366 |
| OpenAI `gpt-6-luna` — 1× Full 6-Question Evaluation (4.2k in / 877 out) | ₹0.087 | ₹0.087 |
| Sarvam TTS — 6 × 400 chars = 2,400 chars (incl. 18% GST) | ₹8.496 | ₹5.664 |
| Sarvam STT Batch — 6 × 125s = 12.5 mins (incl. 18% GST) | ₹7.228 | ₹7.228 |
| AWS S3 Storage + 1× Egress Playback (13.75 MB) | ₹0.132 | ₹0.132 |
| **Total Worst-Case Direct Cost (incl. GST)** | **₹16.31** (\$0.181) | **₹13.48** (\$0.150) |
| **With Max Draft Retries (18× Q-gen calls)** | **₹17.04** | **₹14.21** |
| Placeholder Sale Price (`₹349` incl. 18% GST → `₹295.76` net ex-GST) | **₹279.45 net profit (~94.5% margin)** | **₹282.28 net profit (~95.4% margin)** |

### 5.2 Heavy Power-User Candidate Monthly Cost (Excl. Paid Interviews)

Assumes an extreme power candidate maxing out limits in a single month: 1× 60k-char onboarding prefill + 10× 60k-char 40-role resume structurings + 10× 60k-char 40-role score updates (full monthly allowance) + 10× 28k-char AI comparisons + 200× max-context assistant chat turns + 60 SES emails + 150 MB AWS egress + 100 MB S3 storage:

| Component | Monthly Worst-Case Cost (USD) | Monthly Worst-Case Cost (INR) |
|---|---:|---:|
| OpenAI `gpt-6-luna` (`candidate` + `resume` + `scoring` + `assistant`) | \$0.2540 | **₹22.86** |
| AWS Variable (60 SES emails + 150 MB egress + 100 MB S3) | \$0.0249 | **₹2.24** |
| **Subtotal (Digital PDF/DOCX/Paste CVs — No Textract)** | **\$0.2789** | **₹25.10 / mo** |
| *Optional:* AWS Textract OCR (if all 10 uploads are 10-page scanned PDFs = 100 pages) | +\$0.1500 | +**₹13.50 / mo** |
| **Total Extreme Power Candidate (With 10× 10-Page Textract)** | **\$0.4289** | **₹38.60 / mo** |

**Revenue Comparison (Ex-GST Net Realization):**
- **Direct Candidate Monthly (`₹149` incl. GST → `₹126.27` net):** Margin = **+₹101.17 (80.1%)** without Textract; **+₹87.67 (69.4%)** with 10×10p Textract.
- **Direct Candidate Annual (`₹1,199` incl. GST → `₹84.68/mo` net):** Margin = **+₹59.58 (70.4%)** without Textract; **+₹46.08 (54.4%)** with 10×10p Textract.
- **College Annual 1,000-Seat (`₹3,79,999` ex-GST → `₹31.67/seat/mo` net):** Margin = **+₹6.57 (20.7%)** without Textract, **−₹6.93 (NEGATIVE)** if an unthrottled student burns 10×10p Textract + 200 chat turns! *(Cap assistant turns & Textract calls per month to protect college-seat margin.)*
- **Employer Monthly (`₹4,999` ex-GST/mo):** Direct variable cost is **< ₹15/mo** (KYB + emails + API egress) → **> 99% gross margin**.

---

## 6. End-to-End Monthly Cost Projections by Scale (Stress / Worst-Case Blended)

**Stress-test per-MAU assumptions (deliberately conservative — well above typical usage):**
- Every MAU runs: 1× 30k prefill + 3× 30k/40-role resume structurings + 3× 30k/40-role score updates + 2× 28k comparisons + 50× max-context assistant turns + 30 SES emails + 150 MB AWS internet egress + 50 MB S3 storage.
- **20% of MAU** upload a **10-page scanned PDF** triggering AWS Textract (once AWS Paid plan is enabled).
- **25% of MAU** complete **1 full worst-case Mock Interview** (6Q, 12.5m STT, 2,400-char `bulbul:v3` TTS, incl. 18% GST).
- AWS Bandwidth deducts the 100 GB/month free tier; Cognito Essentials deducts the 10,000 MAU free tier.
- Excludes future Payment Gateway MDR (~2%) and Vercel Pro (\$20/seat/mo once commercial).

| Scale (MAU) | AWS Base Infra (Prod + UAT) | OpenAI (`gpt-6-luna`) | Sarvam AI (incl. GST) | AWS Textract | AWS Cognito | AWS Bandwidth Egress | AWS S3 + SES | **Total Monthly (USD)** | **Total Monthly (INR)** | **All-In Cost / MAU** |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **100 MAU** *(Current shape)* | \$84.54 | \$6.52 | \$4.37 | \$0.30 | \$0.00 | \$0.00 | \$0.43 | **\$96.15** | **₹8,654** | **₹86.54** |
| **1,000 MAU** *(Prod `t3.med`/`t4g.sm` + UAT)* | \$118.00 | \$65.20 | \$43.68 | \$3.00 | \$0.00 | \$5.46 | \$4.25 | **\$239.59** | **₹21,563** | **₹21.56** |
| **10,000 MAU** *(Prod Multi-AZ HA + UAT)* | \$362.00 | \$651.99 | \$436.76 | \$30.00 | \$0.00 | \$153.02 | \$42.50 | **\$1,676.28** | **₹1,50,865** | **₹15.09** |
| **50,000 MAU** *(Prod Scaled ECS/RDS + UAT)* | \$1,100.00 | \$3,259.96 | \$2,183.82 | \$150.00 | \$600.00 | \$808.82 | \$212.50 | **\$8,315.10** | **₹7,48,359** | **₹14.97** |

> **Impact of `gpt-6-luna` at 10,000 MAU:** Had BharatPath stayed on `gpt-5.4-mini-2026-03-17`, the OpenAI line at 10,000 MAU would be **~\$5,540/mo (₹4.99 lakh/mo)** instead of **\$652/mo (₹58,679/mo)** — a direct saving of **₹4.40 lakh/month**!

---

## 7. Immediate Action Plan & Cost Guardrails Before Launch

1. **Upgrade AWS Account `335345888157` from Free Plan → Paid Plan immediately** (`Billing → Upgrade plan`) so production/UAT do not shut down when credits expire, and to unblock **AWS Textract** (scanned CVs), **RDS 7-day backups**, and **GuardDuty**.
2. **Switch OpenAI model env vars to `gpt-6-luna`** across Prod and UAT (`SCORING_MODEL_ID`, `RESUME_STRUCTURING_MODEL_ID`, `INTERVIEW_QUESTION_MODEL_ID`, `INTERVIEW_EVALUATION_MODEL_ID`, `ASSISTANT_MODEL_ID` — and update defaults in `backend/app/settings.py`). Note: pin a dated snapshot once OpenAI publishes one for `gpt-6-luna` if replay provenance requires immutability.
3. **Switch `SARVAM_TTS_MODEL` from `bulbul:v3` → `bulbul:v4-flash`** to immediately cut Mock Interview TTS cost by **33%** (₹8.50 → ₹5.66 incl. GST per worst-case session).
4. **Enable Rate Limiting & Add Per-User AI Quotas:**
   - ~~Set `RATE_LIMIT_GLOBAL_ENABLED=true` in Prod and UAT.~~ On by default since 2026-12-24 (branch `Rishabh/SecurityChecks`): take the line out of both `.env` files instead.
   - ~~Add per-IP throttle on unauthenticated onboarding `resume/preview`.~~ There is one: 300 an hour per address, because a college hall is one address. Every ceiling is in `docs/APIs.md`.
   - Add monthly per-candidate caps on `assistant` chat (e.g., 100 messages/month), `resume` structuring (e.g., 20 uploads/edits/month), `resume/comparison` (e.g., 15/month), and Textract OCR (e.g., 3 scanned PDFs/month).
5. **Prevent the S3 Course Video Egress Bomb:** Host course videos exclusively via **YouTube embeds (`youtube-nocookie.com`)** rather than uploading multi-GB MP4s to `bharatpath-course-media` (or place **Amazon CloudFront** in front of `bharatpath-course-media` and reduce `MAX_VIDEO_BYTES` from 2 GB to ≤ 200 MB).
6. **Request AWS SES Production Access** (out of 200/day sandbox) and verify a dedicated domain identity (replacing `bharatpath63@gmail.com`).
7. **Post-Audit Security Cleanup:**
   - **Detach** `ReadOnlyAccess` and `AWSBillingReadOnlyAccess` from IAM role `bharatpath-instance-uat`.
   - **Revoke** the temporary OpenAI Admin API key (`LogTestingCostDoc`) created for this cost analysis.

---

## 8. What Each Security Extra Would Add (Prices Read 2026-12-24)

From the providers' own price pages for Mumbai, and read again by a second reader. Sized
for **1,000 users in a month**: 3 million requests, 30 GB sent out, 5 GB of logs, 20,000
emails, a 20 GB database, 50 GB of files. USD, ₹90 each; AWS adds 18% GST. The rows are
alternatives and overlap, so **do not add the whole table up**.

| Extra | A month | Worth it when |
|---|---:|---|
| HTTPS certificate (Let's Encrypt), overall and per-route limits, error wording, input checks | \$0 | in place |
| Uptime check (UptimeRobot) and a "the clock still runs" ping (Healthchecks.io) | \$0 | before launch |
| Crash reports (Sentry for one person, or Crashlytics) | \$0 | before launch |
| Own domain: `.in` / `.com` | \$0.65 / \$0.98 | before the first store build |
| Amazon SES out of its sandbox, 20,000 emails | \$2.08 to \$3.28 | before launch |
| Logs kept 180 days (CERT-In asks for them) | \$0.75 | before launch |
| CloudTrail (who changed what in AWS), kept where nobody can delete it | \$0.07, \$0.34 after a year | before launch |
| Database backups for 7 days instead of 1 | \$0 to \$0.67 | before launch (Paid plan) |
| Vercel Pro, for each person who deploys | \$20 | before launch: the free plan is for non-commercial sites |
| GuardDuty (AWS watches for break-ins) | \$6.88 to \$14.02 | first months; the lower price is without the database data check |
| Malware scan of uploads (GuardDuty for S3) | \$1.53 | first months (Paid plan) |
| CloudFront with the AWS firewall (WAF) in front of the API | \$9.10 to \$16.20 | first real traffic |
| Cloudflare Free in front of the API | \$0 | same job; needs the own domain on its nameservers |
| Load balancer / with a second server | \$25.03 / \$47.78 | one server is no longer enough |
| A second, standby database | \$17.95 | an hour without the database costs more than that |
| AWS API Gateway: HTTP / REST | \$3.15 / \$10.50 | only if the API is sold to other companies |
| Cognito's leaked-password and risk checks (Plus) | \$20 for each 1,000 users | not needed: the first can be had for nothing |
| Penetration test by an outside firm | ₹1.8 to 5.7 lakh a year | once before a big launch; ₹4.2 to 13.5 lakh from a CERT-In listed auditor |

- **Everything marked "before launch" comes to about \$26 a month** (₹2,300), of which
  \$20 is Vercel. That is on top of the \$84.54 both environments cost already.
- **GuardDuty, its malware scan, Textract and longer backups need AWS's Paid plan.** The
  upgrade is free, keeps the credit and cannot be undone.
