#!/usr/bin/env node
/**
 * Runs every behavioural test under tests/ (BP-17). The npm groups each
 * named a hand-picked subset, so a test nobody added to a group never ran;
 * this runs them all and fails if any does.
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.resolve(__dirname, '../tests');
const files = fs.readdirSync(dir).filter((name) => name.endsWith('.cjs')).sort();
const failed = [];
for (const name of files) {
  const result = spawnSync(process.execPath, [path.join(dir, name)], { encoding: 'utf8' });
  if (result.status === 0) {
    console.log(`ok   ${name}`);
  } else {
    failed.push(name);
    console.log(`FAIL ${name}`);
    process.stdout.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
  }
}
console.log(`\n${files.length - failed.length}/${files.length} test files passed`);
process.exit(failed.length ? 1 : 0);
