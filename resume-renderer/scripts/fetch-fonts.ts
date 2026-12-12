/**
 * Fills fonts/ with every font file the renderer can ask for, laid out the way
 * Reactive Resume's mirror expects (`fontMirrorPath`): every catalogue font
 * in every catalogue template, with text in all nine of our locales' scripts
 * so the script fallbacks (Devanagari, Bengali, Gurmukhi, Gujarati, Kannada,
 * Tamil, Telugu) are fetched too.
 *
 *   npm run fonts            # needs the internet, once; the server never does
 */
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { createResumePdfFile } from "@reactive-resume/pdf/server";
import { fontMirrorPath } from "@reactive-resume/fonts/sources";
import catalogue from "../catalogue.json" with { type: "json" };
import { toResumeData, type View } from "../src/adapter";

const OUT = join(process.cwd(), "fonts");
const seen = new Set<string>();
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	const response = await realFetch(input, init);
	if (response.ok && !seen.has(url)) {
		seen.add(url);
		const target = join(OUT, fontMirrorPath(url));
		if (!existsSync(target)) {
			mkdirSync(dirname(target), { recursive: true });
			writeFileSync(target, new Uint8Array(await response.clone().arrayBuffer()));
		}
	}
	return response;
}) as typeof fetch;

const scripts = "Priya Sharma — प्रिया শর্মা ਪ੍ਰਿਆ પ્રિયા ಪ್ರಿಯಾ பிரியா ప్రియ मराठी";
const view: View = {
	name: scripts,
	headline: `Analyst ${scripts}`,
	location: "Pune",
	summary: `Summary *italic* ${scripts}`,
	contacts: [
		{ label: "Email", text: "a@b.in", url: "mailto:a@b.in" },
		{ label: "Phone", text: "+91 98765 43210", url: "" },
		{ label: "LinkedIn", text: "linkedin.com/in/x", url: "https://linkedin.com/in/x" },
	],
	experience: [{ title: "Analyst", company: scripts, location: "Pune", kind: "Full-time", dates: "Jan 2022 – Present", description: scripts, highlights: [scripts], skills: "SQL" }],
	education: [{ qualification: "B.Com", field: scripts, institution: scripts, location: "", dates: "2018 – 2021", grade: "8.4", description: "" }],
	skills: ["SQL", scripts],
	projects: [{ name: scripts, role: "Lead", dates: "2023", description: scripts, technologies: "Python", url: "https://x.in", url_text: "x.in" }],
	certifications: [{ name: scripts, issuer: "X", dates: "2022", credential: "1", url: "", url_text: "" }],
	languages: [{ name: "Hindi", level: "Native" }],
	achievements: [scripts],
	interests: [scripts],
	other_sections: [{ heading: "Volunteering", items: [scripts] }],
	headings: {},
};

const accent = "rgba(30, 58, 95, 1)";
const jobs: [string, string][] = [];
for (const font of catalogue.fonts) jobs.push(["onyx", font]);
for (const template of catalogue.templates) jobs.push([template, catalogue.fonts[0]!]);
for (const [template, font] of jobs) {
	const data = toResumeData({ template, view, style: { font, accent }, picture: null });
	await createResumePdfFile({ data, filename: "x.pdf", template: data.metadata.template });
	process.stdout.write(".");
}
console.log(`\n${seen.size} font files mirrored in ${OUT}`);
