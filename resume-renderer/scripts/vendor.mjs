#!/usr/bin/env node
/**
 * Copies the five Reactive Resume packages the renderer needs from a local
 * clone of https://github.com/reactive-resume/reactive-resume into vendor/,
 * pinned to one commit, and nothing else of that project.
 *
 *   node scripts/vendor.mjs "D:/Bharatpath Daily/reactive-resume"
 *
 * - Only packages/{schema,resume,pdf,fonts,utils}/src and their package.json.
 * - Tests, fixtures and browser-only files are left out.
 * - Each package.json keeps name, type, exports and imports; its
 *   dependencies move to resume-renderer/package.json (pinned there), so the
 *   pnpm "workspace:" and "catalog:" specifiers never reach npm.
 * - Our changes to upstream code are patch files in patches/, applied after
 *   the copy. Never edit vendor/ by hand: the next run overwrites it.
 * - vendor/UPSTREAM.json records the commit; vendor/LICENSE is upstream's MIT
 *   licence, which must travel with the code.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGES = ["schema", "resume", "pdf", "fonts", "utils"];
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const vendor = join(root, "vendor", "@reactive-resume");

const upstream = process.argv[2];
if (!upstream || !existsSync(join(upstream, "packages"))) {
	console.error("usage: node scripts/vendor.mjs <path to a reactive-resume clone>");
	process.exit(2);
}

const commit = execFileSync("git", ["-C", upstream, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const date = execFileSync("git", ["-C", upstream, "log", "-1", "--format=%cI"], { encoding: "utf8" }).trim();

const skip = (path) =>
	/\.(test|spec)\.(ts|tsx)$/.test(path) ||
	/[\\/](__fixtures__|fixtures)([\\/]|$)/.test(path) ||
	/\.integration\.test\./.test(path);

rmSync(join(root, "vendor"), { recursive: true, force: true });
mkdirSync(vendor, { recursive: true });

for (const name of PACKAGES) {
	const from = join(upstream, "packages", name);
	const to = join(vendor, name);
	cpSync(join(from, "src"), join(to, "src"), { recursive: true, filter: (path) => !skip(path) });
	const pkg = JSON.parse(readFileSync(join(from, "package.json"), "utf8"));
	const kept = { name: pkg.name, version: pkg.version ?? "0.0.0", private: true, type: pkg.type };
	if (pkg.exports) kept.exports = pkg.exports;
	if (pkg.imports) kept.imports = pkg.imports;
	writeFileSync(join(to, "package.json"), `${JSON.stringify(kept, null, "\t")}\n`);
}

cpSync(join(upstream, "LICENSE"), join(root, "vendor", "LICENSE"));
writeFileSync(
	join(root, "vendor", "UPSTREAM.json"),
	`${JSON.stringify({ repository: "https://github.com/reactive-resume/reactive-resume", commit, date, packages: PACKAGES, license: "MIT" }, null, "\t")}\n`,
);

const patches = join(root, "patches");
if (existsSync(patches)) {
	for (const file of readdirSync(patches).filter((f) => f.endsWith(".patch")).sort()) {
		execFileSync("git", ["apply", "--directory=resume-renderer/vendor", join(patches, file)], {
			cwd: resolve(root, ".."),
			stdio: "inherit",
		});
		console.log(`applied ${file}`);
	}
}

console.log(`vendored ${PACKAGES.join(", ")} at ${commit.slice(0, 12)} (${date})`);
