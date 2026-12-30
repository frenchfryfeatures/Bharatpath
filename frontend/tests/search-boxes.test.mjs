import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

// One search box on every student list (2026-12-30).
test("jobs, courses, the board and invites draw the same search box", () => {
  for (const file of [
    "features/student/jobs/job-feed.tsx",
    "app/(portal)/student/courses/page.tsx",
    "features/student/board/application-board.tsx",
    "features/student/invites/invites-page.tsx",
  ]) {
    const source = read(file);
    assert.match(source, /className=\{[^}]*searchBoxClass/, file);
    assert.match(source, /className=\{searchInputClass\}/, file);
  }
});
