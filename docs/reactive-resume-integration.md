# Reactive Resume → BharatPath resume builder: integration approach

Written 2026-12-03. Upstream analysed: `reactive-resume/reactive-resume`
v6.1.2, commit `22449107d00b983989ddeb3a8705ef8d95957878` (2026-12-01),
cloned shallow at `D:\Bharatpath Daily\reactive-resume` — **outside this
repo.** Only five of its packages are vendored into `resume-renderer/vendor/`
(§0).

Goal, in the order asked:

1. **The logic updates, the UI stays the same.** The web and mobile builder
   screens keep calling `/candidate/resume-builder/*` with the same request
   and response shapes (backend-guide/18). What changes is what sits behind
   those routes.
2. **More features later** come from upgrading our `resume_builder` module
   with Reactive Resume's (RR) engine and logic, additively.

---

## 0. What was built (2026-12-03)

Phase 1 and the first rows of Phase 2, in one change, with these decisions
taken on the way:

| Plan said | Built |
|---|---|
| Engine switch `typst`/`rxresume`, Typst retired later | **Typst removed outright.** One renderer, no switch: two engines would mean two sets of templates to keep byte-stable |
| Keep our four keys | Kept, and **nine more**: 13 templates, names ours (Classic, Modern, Minimal, Sidebar, Executive, Corporate, Professional, Elegant, Structured, Timeline, Prestige, Spotlight, Contemporary). The upstream layout behind each is `domain.Template.engine_template`, server-side only |
| Design options | **Font** (14, mirrored) and **accent colour** (8), in `resume_builder_drafts.style` (migration 0036) |
| No photo (§5) | **Optional profile photo**, at the user's request: off by default, printed only in the builder's PDF when switched on. Reverses part of the 2026-10-09 rule for this one case; **the client should confirm** |
| `adapter.py` in Python | `src/adapter.ts` in the renderer: it maps the API's already-formatted `template_view` to Reactive Resume's `ResumeData` and HTML-escapes every string |
| PNG or SVG previews | PNG only (pdfium); `format: "svg"` is 422 |

Verified: every template draws an empty and a full draft; hostile text is
printed, not run; only https/mailto links; repeat renders are byte-identical;
Devanagari, Bengali and Tamil shape; every font loads offline; the photo
prints only when sent; our hidden-text detector finds nothing in our own
layouts (`backend/tests/integration/test_resume_renderer.py`). The image
builds and renders on Linux (`resume-renderer/Dockerfile`).

Where things are:

- `resume-renderer/` — the service (`src/server.ts`, `src/adapter.ts`),
  `scripts/vendor.mjs` (re-vendor: `node scripts/vendor.mjs <clone>`),
  `scripts/fetch-fonts.ts` (rebuild the font mirror), `catalogue.json`
  (fonts and layouts, held equal to `domain.py` by a test).
- Backend: `resume_builder/{domain,rendering,service,schemas}.py`,
  `profile_images.service.own_photo_bytes`, migration
  `0036_resume_builder_styles`.
- Web: `features/student/onboarding/components/resume-style-panel.tsx`.
  Mobile: `components/resume-builder/ResumeStylePanel.tsx`.
- Deploy: `renderer` service in `deploy/docker-compose.prod.yml`, built by
  `deploy/ship.sh`; CI starts it before pytest.

The remaining Phase 2 rows (section order, rich text, ATS check, DOCX,
import) are still open and still client decisions.

---

## 1. What each side is

### BharatPath today (`backend/app/modules/resume_builder`, ~1,560 lines)

| Piece | What it does |
|---|---|
| `domain.py` | `prefill` (CV + onboarding → draft), `template_view` (draft → printable strings), `scoring_fields` (draft → what Layer 1 reads), personal-detail and date validation |
| `rendering.py` | Typst, 4 `.typ` templates, bundled Noto fonts (all 9 scripts), PDF / PNG / SVG, byte-identical output |
| `service.py` / `router.py` | 8 routes: templates, draft get/put/reset/keep, preview, download (counted), push (unconfirmed `BUILDER` version) |
| Draft shape | `resume.structuring.StructuredResume` — the review screen's document. No photo, age, gender or score field, by invariant |
| Clients | Web: `frontend/features/student/profile/resume-builder-editor.tsx`, `store/student/resume-builder.api.ts`. Mobile: `screens/onboarding/ResumeBuilderScreen.tsx`, `components/resume-builder/*`, `services/api/resumeBuilder.ts` |

### Reactive Resume (TypeScript monorepo, MIT)

| Package | Use to us | Notes |
|---|---|---|
| `packages/schema` | **The data model** (`resume/data.ts`, zod): sections with `hidden` items, rich-text HTML descriptions, multiple roles per company, custom sections, page layout (main/sidebar columns, section order), design (colours, typography, entry-header styles) | Has `picture` and `references` — see §5 |
| `packages/pdf` | **The renderer**: 19 templates (React components) laid out by `@formepdf` (WASM), harfbuzz shaping and font subsetting, `server.tsx` → `createResumePdfFile` | Fonts from a catalogue on Google Fonts / jsDelivr, or an operator **mirror** (`resolveFontSource`) |
| `packages/resume` | ATS lint (`ats/`: rules over the data), ATS-from-PDF analysis + job-description keyword match (`ats-pdf/`), stylesheet engine, page-fit/"spill" logic, section sort, patch/word-diff | Pure TS, no I/O |
| `packages/fonts`, `utils` | Font catalogue (Devanagari etc. present), helpers | |
| `packages/docx`, `odt` | DOCX / ODT export of the same data | Optional later |
| `packages/import` | JSON Resume, LinkedIn export, RR v4/v5 JSON, plain text, PDF lines | Optional later |
| `packages/ai`, `api`, `auth`, `db`, `apps/*` | Their own LLM prompts, ORPC API, Better-Auth, Drizzle/Postgres, the web/mobile apps | **Not used.** We have our own of each |

The renderer's dependency set is closed: `pdf → resume, schema, fonts,
utils` and nothing else from the monorepo (~4.5 MB of source). That is what
makes a partial integration possible without bringing in the whole project.

---

## 2. Options considered

| | Option | Verdict |
|---|---|---|
| A | Embed RR's editor (iframe / fork its web app) | **No.** Replaces our UI (the opposite of goal 1), brings its auth, DB, AI, photo upload, and a second place a CV lives |
| B | Port RR's templates and rules into Python/Typst by hand | Possible for 2–3 layouts; loses RR's layout engine, ATS rules and every future upstream fix. A rewrite, not an integration |
| C | **A render sidecar built from RR's renderer packages, called by our Python module through one adapter** | **Recommended.** Contract-preserving, upstream stays pullable, our invariants stay in Python where they are tested |

---

## 3. Recommended architecture (option C)

```
web / mobile (unchanged screens)
        │  /candidate/resume-builder/*  (same routes, same shapes)
        ▼
resume_builder (Python) ── validation, prefill, scoring_fields, push, counting  ← unchanged
        │
        ├─ rendering.py  ──► engine "typst"   (today, kept as fallback)
        │                └─► engine "rxresume" ─ HTTP ─► resume-renderer (Node sidecar)
        │                                                  ├─ @reactive-resume/pdf  (server.tsx)
        │                                                  ├─ @reactive-resume/schema / resume / fonts / utils
        │                                                  └─ local font mirror (no internet)
        └─ adapter.py: StructuredResume ⇄ RR ResumeData   (the only place the two shapes meet)
```

### 3.1 Getting RR's code without copying the whole project

- New top-level folder **`resume-renderer/`** (its own `package.json`, a
  ~150-line Node service). It does **not** contain RR's repo.
- **`resume-renderer/scripts/vendor.mjs`** copies exactly
  `packages/{schema,resume,pdf,fonts,utils}` from a pinned upstream commit
  into `resume-renderer/vendor/`, drops their tests and fixtures, and writes
  `vendor/UPSTREAM.json` (commit, date, licence). The clone in
  `D:\Bharatpath Daily\reactive-resume` is the source; CI can fetch the same
  commit by tarball.
- Our changes to RR code live as **patch files** (`resume-renderer/patches/`,
  applied by the script), never as edits in `vendor/`. Upgrading upstream =
  bump the commit, rerun, fix patches that no longer apply.
- RR's `LICENSE` (MIT) is copied into `vendor/` and named in a NOTICE.

Alternative if the team prefers isolation: the same service in a separate
repository with RR as a pinned git submodule, shipped as a container image.
Same design, one more repo to deploy.

### 3.2 The sidecar's contract (internal only, never exposed)

```
POST /render   {template, data: ResumeData, format: "pdf"|"png", ppi?}  → bytes / base64 pages
POST /lint     {data: ResumeData}                                       → ATS findings     (phase 2)
GET  /health
```

- Bound to `127.0.0.1` on the EC2 host (another process beside API, worker,
  beat), a container on ECS later. No auth surface because it is not
  reachable; the API calls it with a short timeout.
- **No network egress**: fonts come from a mirror baked into the image
  (`fontMirrorUrl` → local files). This keeps text in `ap-south-1` (N2) and
  output independent of a CDN.
- Stateless: no DB, no storage. Python stays the only owner of drafts,
  versions, files and counts.
- PNG preview: Forme produces PDF; pages are rasterised in the sidecar (RR's
  `fast-png` path) at our 110 ppi, so `PreviewResponse` is unchanged.

### 3.3 The adapter (`resume_builder/adapter.py`, pure → can sit in `domain`)

`StructuredResume → ResumeData`, one direction for rendering:

| Ours | RR |
|---|---|
| `full_name, headline, location, contacts.email/phone` | `basics.*` |
| `contacts.linkedin/github/…/others` | `sections.profiles.items` |
| `summary` | `summary.content` (escaped → HTML) |
| `experience[]` (`highlights` → `<ul>`) | `sections.experience.items` (`period` from our dates) |
| `education[]`, `projects[]`, `certifications[]`, `languages[]` | matching sections |
| `skills[]` | `sections.skills.items` (name only, no level) |
| `achievements`, `interests` | `awards` / `interests` |
| `other_sections[]` | `customSections` |
| — | **`picture.hidden = true`, `url = ""` always; `references` always empty** |

Everything a candidate typed reaches RR as escaped text, exactly as
`template_view` does for Typst today. The adapter is the one function with a
golden test per section.

### 3.4 What stays in Python, untouched

`prefill`, the 422 refusals (`resume_builder_personal_detail`,
`invalid_date`, `too_long`, `incomplete`), `scoring_fields`, push,
`synced_at`/`out_of_date`, download counting, rate limits, erasure. **The
renderer never decides anything** — it draws what it is given.

**Scores cannot move from this work.** A pushed version is scored from
`scoring_fields(draft)`, never from the PDF; the PDF is only the file an
employer opens. Changing renderer changes what employers *see*, which is why
it is a `TEMPLATES_VERSION` bump, not a re-score.

---

## 4. Phases

### Phase 1 — engine swap, contract unchanged (≈ 4–6 days)

1. `resume-renderer/` + vendor script + patches; Node 26 / pnpm per upstream.
2. Font mirror in the image; prove Devanagari, Bengali, Gurmukhi, Kannada,
   Tamil, Telugu, Gujarati shape correctly (our Noto set today covers all nine
   locales — a regression here is a blocker).
3. `adapter.py` + golden tests.
4. `rendering.py` gets an engine switch: setting
   `RESUME_RENDER_ENGINE=typst|rxresume` (default `typst`).
5. **Template mapping keeps our four keys** so no client changes at all:
   `classic → (closest RR single-column)`, `modern → …`, `sidebar → (RR
   two-column)`, `minimal → (RR ATS-plain)`. Exact picks made by rendering a
   sample CV in each RR template and comparing.
6. Determinism: render the same draft twice and compare bytes; patch out any
   creation date/ID Forme writes. Our docs promise byte-identical PDFs.
7. `TEMPLATES_VERSION` bump (still `placeholder-` — the client has not chosen
   designs). Deploy to **UAT first** (`13.235.1.169`), flip the setting there.

**UI work: none.**

### Phase 2 — upgrade the module with RR's features (pick per client decision)

Each is additive: new optional fields / new routes, old clients keep working.

| Feature | From RR | Backend | UI |
|---|---|---|---|
| More templates | 19 layouts in `pdf/templates` | `TEMPLATE_KEYS` + `TemplateKey` Literal + DB CHECK (migration) | Mobile lists them from `/templates` already; widen its `ResumeTemplateKey` type. **Web hardcodes four keys** in `app/(portal)/student/profile/resume/edit/page.tsx` — read them from `/templates` instead |
| Design options (accent colour, font, spacing, entry-header style) | `design`, `typography` in schema | `design` object on the draft (new JSONB column, validated) | A "Style" panel |
| Section order, hide a section/item, two-column placement | `layout`, `hidden` | `layout` on the draft | Drag-to-reorder |
| Rich text in descriptions (bold, lists, links) | HTML descriptions + `resume/markdown.ts` | Store sanitised HTML or Markdown; `scoring_fields` strips to text | Rich-text field |
| Multiple roles at one company | `experience.roles` | `StructuredResume` v3 — **a change to the review screen's shape too** (`SCHEMA_VERSION` bump) | Role list |
| **ATS check** ("will a hiring system read this?") | `resume/ats` rules | `POST /candidate/resume-builder/check` → sidecar `/lint` | Findings list. Must be worded as advice, **never as a number beside our score** |
| JD keyword match | `resume/ats-pdf/jd` | Against a job on our board | Shown on a job page |
| One-page fit | `resume/spill`, page-fit proposals | Suggestion only | |
| DOCX download | `packages/docx` | `POST …/download?format=docx` (counted the same) | Second button |
| Import JSON Resume / LinkedIn | `packages/import` | Into the draft, through the same validation | Import button |

**Not taken**: RR's AI improve/parse prompts (our scoring rule is "the model
reads, code scores", and the builder is deliberately model-free), its
applications tracker (we have the pipeline), cover letters (no product
decision), public resume sharing pages (a CV leaves only through
`resume.service.shared_resume`).

### Phase 3 — retire Typst

When Phase 1 has run in production for a while: delete the `.typ` templates
and the `typst` dependency, keep the Noto fonts (the mirror needs them).

---

## 5. Invariants this must not break

| Rule | Risk from RR | Guard |
|---|---|---|
| No photo reaches an employer (profile-photo reach test, 2026-10-09) | RR has `picture` | **Changed 2026-12-03:** printed only when the candidate switches it on; the API sends it (as a data URL, never a link) only then. `test_the_photo_is_printed_only_when_it_is_sent` and `test_the_photo_is_printed_only_when_switched_on`; no schema carries it |
| Invariant 5 — no age/gender | RR has no such field, but custom sections and `customFields` are free text | Existing `resume_builder_personal_detail` check runs before render; extend it to any new free-text field |
| No third parties' personal data without a rule | RR `references` section (names, phones of referees) | Not mapped. Adding it is a client + privacy decision (`privacy/domain.py`) |
| Invariant 6 — no financial framing | ATS "score" wording in RR | Sidecar returns findings, our copy words them; `check_vocabulary.py` covers our strings |
| Score never drawn as a gauge | RR has no score visual, but ATS UIs often do | Design review on the Phase 2 check screen |
| Data residency (N2) | RR fetches fonts from Google / jsDelivr | Local mirror, no egress from the sidecar |
| Byte-identical PDFs | Unknown in Forme | Phase 1 step 6 |
| Placeholder flag | — | `TEMPLATES_VERSION` stays `placeholder-…` |

Template names: RR's layouts are named after Pokémon (`pikachu`, `gengar`…).
Use **our own keys and display names** for a commercial product; the RR name
appears only in the internal mapping.

---

## 6. Open questions for the team / client

1. Separate sidecar process on the EC2 host acceptable (≈150–300 MB RAM),
   or must rendering stay in-process Python (then option B)?
2. Which RR layouts replace our four placeholders — a client design decision.
3. Phase 2 scope: which rows of the table, in what order.
4. `StructuredResume` v3 (multiple roles, rich text) changes the review
   screen's document too — accept, or keep the builder's richer shape
   separate from the review screen?

## 7. First concrete step

A spike, one day, no production code: build `resume-renderer/` from the
vendored packages, render one sample `StructuredResume` through the adapter
in three RR templates with Hindi and Tamil text, and check (a) shaping,
(b) byte-identical repeat renders, (c) render time and memory on a
`t3.small`-sized box. The results decide question 1.
