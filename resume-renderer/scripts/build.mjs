/**
 * One file, dist/server.mjs: our source and the vendored Reactive Resume
 * packages (TypeScript/JSX) compiled together; every npm dependency stays in
 * node_modules, where @formepdf and harfbuzzjs find their WebAssembly.
 */
import { build } from "esbuild";

await build({
	entryPoints: ["src/server.ts"],
	outfile: "dist/server.mjs",
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	jsx: "automatic",
	sourcemap: false,
	legalComments: "inline",
	banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
	plugins: [
		{
			name: "external-npm",
			setup(b) {
				b.onResolve({ filter: /^[^./#]/ }, (args) =>
					args.path.startsWith("@reactive-resume/") ? undefined : { path: args.path, external: true },
				);
			},
		},
	],
});
console.log("built dist/server.mjs");
