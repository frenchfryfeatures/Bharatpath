# Marketing photography

## Art direction

Lead with aspiration: Indian professionals collaborating, taking responsibility
and building careers in contemporary workplaces. The homepage opens with a
user-supplied photograph of students in a campus atrium.
Use premium composition, natural expressions and clear, high resolution imagery.
Keep India present through verified settings and Indian professionals, rather
than using flags or visual stereotypes as a substitute for relevant photography.

The homepage "Explore by industry" section is a typographic, icon-led index
with no photographs (2026-11-25): twelve photo tiles in a row read as an album.
Do not put photographs back into it.

The "Built for..." section on the Students, Employers and Colleges pages is one
photo beside a general introduction (`AudienceIntro`, 2026-11-25), not a grid
of sector or institution-type cards: no list of business or college types is
ever complete, and the ones left out read as excluded.

Reject dim event snapshots, posed thumbs-up groups, dated computer labs,
street scenes and rural portraits: every image should read as the premium end
of the Indian job market -- modern offices, confident professionals,
convocations, well-kept campuses and laboratories.
Avoid manual labour, informal shop counters, small repair workshops and distressed
settings as the primary visual identity. Keep each image relevant to its section;
do not present a hotel as a technology workplace or a cash close-up as a career.
Photographs illustrate career possibilities, not guaranteed roles or salaries.
Source captions and alt text describe the actual image. Some internal placement
keys retain their historical names to avoid disrupting component assignments.

The 28 public photo placements use unique photographs. The stock photographs
are documented as taken in India. Check the location and the activity shown; ethnicity tags and the
photographer's home country alone do not establish where an image was made.

- Current assets: `frontend/public/images/marketing/india/` and
  `frontend/public/images/marketing/home-hero-campus.png`
- Source pages, source locations, licences and download URLs:
  `frontend/public/images/marketing/india/sources.json`
- Generated image registry: `frontend/content/indian-marketing-photos.ts`
- Page assignments: `PHOTO_PLACEMENTS` in
  `frontend/components/marketing/photography.tsx`
- Collection script: `node scripts/collect-indian-marketing-images.mjs`
  (optionally pass placement names to download only those images).
- Audit a running site: `node scripts/check-marketing-photography.mjs`
  (optionally pass its origin URL).

The collection uses Pexels and free Unsplash stock under their respective
licences. Images illustrate the relevant activities and places; they do not
identify BharatPath clients or imply endorsement. Source locations are retained
in the registry for future review. University images depict college study or
laboratories; technical images depict research or modern industrial environments;
healthcare images depict clinical work or contemporary care settings. City
photographs match the named cities.

Each photograph appears once across Home, Students, Employers, Colleges, About
and Jobs. Shared components receive explicit image assignments. The audit checks
all rendered stock photo placements for approved India provenance and compares image
contents, so renamed duplicate files also fail. Brand logos remain shared.

Assets retain up to 2048 by 2400 pixels, encoded as WebP at quality 90. Next.js
supplies responsive sizes, quality 90, lazy loading below the hero and hero preloading.
There is no runtime dependency on external image hosts. The stock collection uses
the India subdirectory and its registry.
