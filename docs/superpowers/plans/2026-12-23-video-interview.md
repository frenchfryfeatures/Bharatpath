# Video Interview Implementation Plan

> **For agentic workers:** built task by task in one session (superpowers:executing-plans). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a second, higher-priced kind of mock interview: the audio interview with the student's face on screen, a photo every 5 seconds, live checks, and an "On camera" section in the report.

**Architecture:** the audio flow is reused whole. A session gains a `mode`; photos upload per answer after the answer is stored; a task reviews each answer's photos once, then deletes them; pure code turns the stored observations into levels in words when the report is read.

**Tech Stack:** FastAPI, Postgres, Celery, S3, OpenAI Responses API; Expo SDK 54 with `expo-camera`, `expo-blur`, ML Kit face detection.

**Spec:** `docs/superpowers/specs/2026-12-23-video-interview-design.md`

## Global Constraints

- Audio interviews behave as they do now, apart from the 3-minute limit. `POST /sessions` with no body is an audio session.
- Answer limit 180 s; preparation 30 s; largest recording 3 MB.
- One photo every 5 s while recording; at most 36 an answer; 1 KB to 400 KB each.
- Photos are deleted once reviewed, and always within 24 hours. No route returns a photo.
- No age column or field anywhere (invariant 5). The "I am 18 or older" line is part of the versioned consent wording, for video only.
- No field in `interview/schemas.py` named like a score. Levels are STRONG, DEVELOPING, FOCUS_AREA.
- Nothing about the camera reaches `integrity`, `scoring`, an employer, a college or staff.
- The model never infers emotion, identity, age, or anything about a body, religion or disability.
- Off by default: `config_values` `interview.video` `{"enabled": false}`; `INTERVIEW_VISION_PROVIDER=none`.
- Video price is a placeholder (₹499) until the client gives one.

## Review Focus

1. Camera refused, or taken by a call, mid-interview: the audio answer still saves.
2. Photos that never upload, or arrive after the interview is finished: the report still opens.
3. The student turns the camera off while a review is running: the result is discarded, the photos go.
4. An app version that knows nothing about video opens a video session: it works as audio.
5. A re-recorded answer: photos of the discarded take are never uploaded.

---

### Task 1: Answers of 3 minutes

**Files:** `backend/app/modules/interview/{bank,domain,service,sarvam}.py`; `mobile-app/screens/interview/PracticeAnswer.tsx`, `mobile-app/services/api/interview.ts`; `frontend/app/(portal)/student/interview/[sessionId]/{page.tsx,feedback/practice.tsx}`. Tests: `backend/tests/unit/test_interview_domain.py`, `backend/tests/integration/test_interview_questions.py`.

**Produces:** `ANSWER_SECONDS = 180`, `MAX_ANSWER_BYTES = 3 MiB`, `service.IN_SESSION_HEARING_SECONDS = 20.0`.

- [x] Test: 180 s and 185 s are accepted, 186 s refused; 2.9 MB accepted, over 3 MiB refused.
- [x] Test: `next_question` with a transcriber slower than the limit still writes the question, and stores no transcript.
- [x] Implement; `next-question` waits 60 s on the phone.

### Task 2: Mode, price, consent

**Files:** create `interview/visual_domain.py`, `alembic/versions/0048_video_interviews.py`; modify `interview/{models,repository,service,schemas,router}.py`, `subscriptions/catalogue.py`, `billing/service.py`, `alembic/versions/0001_baseline_schema.py`, `privacy/{domain,repository}.py`, `scripts/seed_config.py`. Tests: `tests/unit/test_interview_visual_domain.py`, `tests/integration/test_video_interview.py`.

**Produces:**
- `VIDEO_INTERVIEW_PRODUCT = ProductEntry("VIDEO_INTERVIEW_SESSION", 49_900)`
- `interview_sessions.mode` (`AUDIO` default, `VIDEO`), fixed by `guard_interview_session_write`; a VIDEO session needs a purchase of the video product.
- Tables `interview_video_consents` (one per session) and `interview_photo_sets` (one per answer; `UPLOADING, STORED, REVIEWED, FAILED, REMOVED`).
- `service.offer(...).video`, `checkout_terms(..., mode, consent_version)`, `start_session(..., mode, consent_version, leave_out, use_video_purchase)`.
- `GET /candidate/interview/video-consent`.

- [x] Tests: switched off means no video offer and 404 at checkout; checkout and start without the current consent version are 409 `interview_video_consent_required`; an audio purchase cannot start video; a video purchase can start audio when asked; no body starts audio; the mode cannot be changed in the database.

### Task 3: Photos, review, deletion

**Files:** create `interview/{vision,openai_vision,visual_service,visual_copy}.py`, `app/tasks/review_interview_photos.py`; modify `core/openai_responses.py`, `settings.py`, `tasks/{routing,schedule}.py`, `infra/terraform/s3.tf`.

**Produces:**
- `POST /sessions/{id}/answers/{n}/photos/upload` `{sizes: [int]}`; `POST .../photos/complete` `{camera_off_seconds}`; `DELETE /sessions/{id}/camera`.
- Event `interview.photos_stored` → task `interview.review_photos(photo_set_id)`; hourly task `interview.clear_photos`.
- `visual_domain.parse_observations(raw, photo_ids)`, `visual_domain.assemble(answers, leave_out) -> CameraFeedback`.
- Report field `on_camera` (null for audio): `PENDING, READY, NOT_ENOUGH, FAILED, REMOVED`.

- [x] Tests: strict parsing; an issue seen in one answer is never reported; levels; flags; leave-out; blocked words in `detail`; end to end with the stub: upload, review, photos gone, report; model failure; withdrawal during a review; erasure keys; the request sent to OpenAI.

### Task 4: The app

**Files:** create `mobile-app/screens/interview/{VideoSetupScreen,VideoInterviewScreen}.tsx`, `mobile-app/components/interview/{CameraFrame,CameraStage,FramingPicture,GlassButton,GlassPanel,LevelBadge,LiveChecks,ModePicker,OnCameraReport,RecordButton}.tsx`, `mobile-app/hooks/{useInterviewSession,useLiveCamera}.ts`, `mobile-app/utils/{cameraChecks,photoLoop,livePhoto,interviewText}.ts`, `mobile-app/services/api/interviewPhotos.ts`, `mobile-app/app/video-setup.tsx`; modify `InterviewSessionScreen.tsx` (uses the shared hook), `MockInterviewIntroScreen.tsx`, `InterviewReportScreen.tsx`, `services/api/interview.ts`, `app.json`, `package.json`. Tests: `mobile-app/tests/{camera-checks,photo-loop,video-interview}.cjs`.

**Produces:** `readChecks(readings, leaveOut)`, `nextTip(shown, problems, at)`: at most 3 tips an interview, one a question, 60 s apart, none in the first 10 s, each kind once, the third kept for serious cases.

- [x] Tests for the check and tip rules, and that the audio screen still records and sends as before.

### Task 5: Website report, documents, full checks

- [x] Website report shows "On camera". `docs/answers-log.md`, `docs/plan.md`, `CLAUDE.md`, backend guide 02 and 09, `docs/progress.md`.
- [x] `ruff`, `mypy`, `lint-imports`, invariants 5 and 6, `pytest`; app and website type checks, lint and tests.

## Not in this build

- Video on the website (the report is shown there; recording is phone only). **Built the
  next day**, 2026-12-24, on request: `docs/progress.md`.
- Telling staff anything about the camera.
