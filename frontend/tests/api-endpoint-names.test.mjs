import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// Every file that adds requests to the shared API adds them to one table. A name
// used twice keeps whichever loaded first, so a screen quietly asks for something
// else; the browser says so only in its console.
test("no two requests on the shared API have the same name", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const files = ["store", "features"].flatMap((folder) =>
    fs.readdirSync(path.join(root, folder), { recursive: true }).map((file) => path.join(root, folder, file)),
  ).filter((file) => /\.tsx?$/.test(file));
  const seen = new Map();
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    if (!source.includes("baseApi.injectEndpoints")) continue;
    for (const [, name] of source.matchAll(/^\s*(\w+):\s*(?:builder|build|b)\.(?:query|mutation|infiniteQuery)\b/gm)) {
      seen.set(name, [...(seen.get(name) ?? []), path.relative(root, file)]);
    }
  }
  assert.ok(seen.size > 100, `only ${seen.size} requests were found`);
  assert.deepEqual([...seen].filter(([, where]) => where.length > 1), []);
});
