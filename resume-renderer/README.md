# resume-renderer

Draws the resume builder's PDFs. Internal: only the API calls it. Built from
five packages of [Reactive Resume](https://github.com/reactive-resume/reactive-resume)
(MIT, `vendor/LICENSE`), vendored at the commit in `vendor/UPSTREAM.json`.
Why and how: [`docs/reactive-resume-integration.md`](../docs/reactive-resume-integration.md).

```bash
npm ci                 # once
npm run dev            # :8300, what scripts/dev_all.sh runs
npm run build && npm start
npm run smoke          # render scripts/sample-request.json
npm run gallery        # every template, for looking at
```

- `POST /render` `{template, view, style: {font, accent}, picture}` → PDF.
  `view` is `resume_builder.domain.template_view(...)`; `picture` is a
  `data:image/jpeg|png;base64,...` URL or null.
- `GET /health`, and `GET /fonts/*`, the font mirror it reads itself.
- **Offline**: every fetch other than its own font mirror and `data:` URLs is
  refused. No logs of request bodies (they are CVs).

Changing anything here changes what employers receive: bump
`TEMPLATES_VERSION` in `backend/app/modules/resume_builder/domain.py`.

- **Upstream update**: `node scripts/vendor.mjs "<path to a reactive-resume clone>"`.
  Never edit `vendor/` by hand; put changes in `patches/*.patch`.
- **Fonts**: `npm run fonts` re-records every file the catalogue needs into
  `fonts/` (needs network once). The mirror is committed and shipped in the
  image. A character none of them has never fails a resume: common symbols
  become a plain one (`PLAIN` in `src/adapter.ts`), the rest print as "?".
- **A new font or layout**: `catalogue.json` and `domain.py` together; a
  backend test holds them equal.
