/* global __dirname */
// One search box on every student list (2026-12-30).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SCREENS = {
  'screens/jobs/JobsFeedScreen.tsx': 'searchBar',
  'screens/courses/CoursesListScreen.tsx': 'searchBar',
  'screens/board/ApplicationBoardScreen.tsx': 'search',
  'screens/board/InvitesScreen.tsx': 'search',
};

test('jobs, courses, the board and invites draw the same search box', () => {
  for (const [file, name] of Object.entries(SCREENS)) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const rule = source.split(new RegExp(`\\n  ${name}: \\{`))[1].split('}')[0];
    for (const line of [/borderRadius: 14,/, /minHeight: 52,/, /paddingHorizontal: 16,/, /borderColor: Colors\.surface\.border,/]) {
      assert.match(rule, line, `${file}: ${line}`);
    }
    assert.match(source, /<MagnifyingGlass size=\{16\} color="#5F6B80"/, file);
  }
});
