/**
 * BharatPath's draft, as the API formats it, into Reactive Resume's ResumeData.
 *
 * The API sends `view`: `resume_builder.domain.template_view(content)`, every
 * date, link and contact already formatted and every link already limited to
 * http(s) or mailto. This file only arranges those strings. **Everything a
 * candidate typed is HTML-escaped here**, because Reactive Resume's
 * descriptions are HTML: an unescaped "<" in a job description would be
 * markup.
 *
 * What never reaches the page from here: a references section (other
 * people's contact details), a score, an age or a date of birth. The photo
 * is printed only when the API sends one, and it sends one only when the
 * candidate switched it on for this resume.
 */
import type { ResumeData } from "@reactive-resume/schema/resume/data";
import { defaultResumeData } from "@reactive-resume/schema/resume/default";

export type ContactItem = { label: string; text: string; url: string };

type Job = {
	title: string;
	company: string;
	location: string;
	kind: string;
	dates: string;
	description: string;
	highlights: string[];
	skills: string;
};

export type View = {
	name: string;
	headline: string;
	location: string;
	summary: string;
	contacts: ContactItem[];
	experience: Job[];
	/** Missing from an API older than 2026-12-29, which sends them all as `experience`. */
	internships?: Job[];
	education: {
		qualification: string;
		field: string;
		institution: string;
		location: string;
		dates: string;
		grade: string;
		description: string;
	}[];
	skills: string[];
	projects: {
		name: string;
		role: string;
		dates: string;
		description: string;
		highlights?: string[];
		technologies: string;
		url: string;
		url_text: string;
	}[];
	certifications: {
		name: string;
		issuer: string;
		dates: string;
		credential: string;
		url: string;
		url_text: string;
	}[];
	languages: { name: string; level: string }[];
	achievements: string[];
	interests: string[];
	other_sections: { heading: string; items: string[] }[];
	headings: Record<string, string>;
};

export type RenderStyle = {
	section_order?: string[];
	two_columns?: boolean;
	sidebar_sections?: string[];
	/** A family in Reactive Resume's font catalogue; the API allows only its own list. */
	font: string;
	/** rgba(r, g, b, 1) */
	accent: string;
};

export type RenderInput = {
	template: string;
	view: View;
	style: RenderStyle;
	/** `data:image/jpeg;base64,...` or `data:image/png;base64,...`, or null. */
	picture: string | null;
};

const ICONS: Record<string, string> = {
	LinkedIn: "linkedin-logo",
	GitHub: "github-logo",
	Website: "globe",
	Behance: "behance-logo",
	Medium: "medium-logo",
	"Stack Overflow": "stack-overflow-logo",
	X: "x-logo",
	Instagram: "instagram-logo",
};

/**
 * What people paste that the stored fonts cannot draw, as the nearest thing they can. Anything left over that no
 * font has is printed as "?" by the renderer, which the live preview shows.
 */
const PLAIN: [RegExp, string][] = [
	// Bullets and ticks, with the private codes Word stores its own as.
	[/[●○■□◆◇▪▫◦∙►▶▸➤➢❖✓✔✅☑\uF0A7\uF0B7\uF0D8\uF0FC]\uFE0F?/gu, "•"],
	[/[→⇒➔➜]\uFE0F?/gu, "->"],
	[/←/gu, "<-"],
	[/\s*↑\s*/gu, " up "],
	[/\s*↓\s*/gu, " down "],
	[/[★⭐]\uFE0F?/gu, "*"],
	// Emoji, whole sequences. ©, ® and ™ count as emoji too, and every font has them.
	[/(?![©®™])[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}][\u200D\uFE0F]* ?/gu, ""],
	[/[☆\uFE0F\u20E3]/gu, ""],
];
const PLAIN_FOR_FONT: Record<string, [RegExp, string][]> = {
	"Libre Baskerville": [
		[/≥/gu, ">="],
		[/≤/gu, "<="],
		[/≈/gu, "~"],
	],
};

/** `value` with every printed string made drawable. A link is followed, not printed, so it is left alone. */
function drawable<T>(value: T, swaps: [RegExp, string][]): T {
	if (typeof value === "string")
		return swaps.reduce<string>((text, [from, to]) => text.replace(from, to), value).trim() as T;
	if (Array.isArray(value)) return value.map((item) => drawable(item, swaps)) as T;
	if (value && typeof value === "object")
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [key, key === "url" ? item : drawable(item, swaps)]),
		) as T;
	return value;
}

export function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/** Each non-blank line of free text as its own paragraph. */
function paragraphs(text: string): string {
	return text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => `<p>${escapeHtml(line)}</p>`)
		.join("");
}

function bullets(items: string[]): string {
	const kept = items.map((item) => item.trim()).filter(Boolean);
	return kept.length ? `<ul>${kept.map((item) => `<li><p>${escapeHtml(item)}</p></li>`).join("")}</ul>` : "";
}

function labelled(label: string, value: string): string {
	return value.trim() ? `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value.trim())}</p>` : "";
}

/** Short words one after another, "|" between them. The non-breaking space keeps a "|" off the start of a line. */
function inlineList(items: string[]): string {
	const kept = items.map((item) => item.trim()).filter(Boolean);
	return kept.length ? `<p>${kept.map(escapeHtml).join(" | ")}</p>` : "";
}

const website = (url: string, label: string) => ({ url, label, inlineLink: false });

let counter = 0;
/** Stable ids, so the same draft renders the same bytes. */
const nextId = () => `bp-${(counter++).toString(36)}`;

export function toResumeData(input: RenderInput): ResumeData {
	counter = 0;
	const { style } = input;
	const view = drawable(input.view, [...PLAIN, ...(PLAIN_FOR_FONT[style.font] ?? [])]);
	const data = structuredClone(defaultResumeData);
	const heading = (key: string, fallback: string) => view.headings[key] ?? fallback;

	// --- header ---------------------------------------------------------------
	data.basics.name = view.name;
	data.basics.headline = view.headline;
	for (const contact of view.contacts) {
		if (contact.label === "Email") data.basics.email = contact.text;
		else if (contact.label === "Phone") data.basics.phone = contact.text;
		else if (contact.label === "Location") data.basics.location = contact.text;
		else
			data.basics.customFields.push({
				id: nextId(),
				icon: ICONS[contact.label] ?? "link",
				text: contact.text,
				link: contact.url,
			});
	}

	data.picture = {
		...data.picture,
		hidden: !input.picture,
		url: input.picture ?? "",
		size: 88,
		aspectRatio: 1,
		borderRadius: 6,
	};

	data.summary.title = heading("summary", "Summary");
	data.summary.content = paragraphs(view.summary);
	data.summary.hidden = !view.summary.trim();

	// --- sections -------------------------------------------------------------
	const s = data.sections;
	s.experience.title = heading("experience", "Experience");
	const jobs = (list: Job[]) => list.map((e) => ({
		id: nextId(),
		hidden: false,
		company: e.company,
		position: [e.title, e.kind].filter(Boolean).join(" · "),
		location: e.location,
		period: e.dates,
		website: website("", ""),
		description: paragraphs(e.description) + bullets(e.highlights) + labelled("Skills", e.skills),
		roles: [],
	}));
	s.experience.items = jobs(view.experience);
	// Drawn as the jobs are, under a heading of their own, and always right after them.
	const internships = view.internships?.length
		? {
				id: nextId(),
				type: "experience" as const,
				title: heading("internships", "Internships"),
				icon: "",
				columns: 1,
				hidden: false,
				showHeading: true,
				keepTogether: false,
				startOnNewPage: false,
				items: jobs(view.internships),
			}
		: null;

	s.education.title = heading("education", "Education");
	s.education.items = view.education.map((e) => ({
		id: nextId(),
		hidden: false,
		school: e.institution,
		degree: e.qualification,
		area: e.field,
		grade: e.grade,
		location: e.location,
		period: e.dates,
		website: website("", ""),
		description: paragraphs(e.description),
	}));

	s.projects.title = heading("projects", "Projects");
	s.projects.items = view.projects.map((p) => ({
		id: nextId(),
		hidden: false,
		name: p.name,
		period: p.dates,
		website: website(p.url, p.url ? p.url_text : ""),
		description: labelled("Role", p.role) + paragraphs(p.description) + bullets(p.highlights ?? []) + labelled("Technologies", p.technologies),
	}));

	s.certifications.title = heading("certifications", "Certifications");
	s.certifications.items = view.certifications.map((c) => ({
		id: nextId(),
		hidden: false,
		title: c.name,
		issuer: c.issuer,
		date: c.dates,
		website: website(c.url, c.url ? c.url_text : ""),
		description: labelled("Credential", c.credential),
	}));

	s.languages.title = heading("languages", "Languages");
	s.languages.items = view.languages.map((l) => ({
		id: nextId(),
		hidden: false,
		language: l.name,
		fluency: l.level,
		level: 0,
	}));

	// Sections drawn as one block of text. Skills and interests are among them
	// because Reactive Resume's own sections put one bold name on each row.
	const textBlock = (title: string, content: string) =>
		content
			? {
					id: nextId(),
					type: "summary" as const,
					title,
					icon: "",
					columns: 1,
					hidden: false,
					showHeading: true,
					keepTogether: false,
					startOnNewPage: false,
					items: [{ id: nextId(), hidden: false, content }],
				}
			: null;
	const skills = textBlock(heading("skills", "Skills"), inlineList(view.skills));
	const interests = textBlock(heading("interests", "Interests"), inlineList(view.interests));
	const achievements = textBlock(heading("achievements", "Achievements"), bullets(view.achievements));
	const other = view.other_sections.map((o) => textBlock(o.heading, bullets(o.items))).filter(block => block !== null);
	const extra = [achievements, ...other].filter(block => block !== null);
	data.customSections = [internships, skills, ...extra, interests].filter((block) => block !== null);

	for (const key of Object.keys(s) as (keyof typeof s)[]) {
		s[key].hidden = s[key].items.length === 0;
	}
	// Never printed: other people's names and numbers.
	s.references.items = [];
	s.references.hidden = true;

	// --- layout and look ------------------------------------------------------
	data.metadata.template = input.template as ResumeData["metadata"]["template"];
	data.metadata.layout.pages = [
		{
			fullWidth: false,
			main: ["summary", "experience", internships?.id, "projects", "education", ...extra.map((block) => block.id)].filter(
				(id) => id !== undefined,
			),
			sidebar: [skills?.id, "certifications", "languages", interests?.id].filter((id) => id !== undefined),
		},
	];
	// Only native sidebar designs use a split by default.
	if (!["ditto","azurill","pikachu","gengar","chikorita"].includes(input.template)) {
		const first = data.metadata.layout.pages[0]!;
		first.main.push(...first.sidebar);
		first.sidebar = [];
		first.fullWidth = true;
	}
	if (style.section_order?.length) {
		// Map only known keys to generated IDs. Never pass arbitrary section IDs to a template.
		// Some templates pin the built-in summary above the layout. A custom text
		// block keeps the same heading and formatted content in the requested slot.
		const summary = data.summary.hidden ? null : textBlock(data.summary.title, data.summary.content);
		data.summary.hidden = true;
		data.summary.content = "";
		if (summary) data.customSections.push(summary);
		const blocks = new Map<string, (string | undefined)[]>([
			["summary", [summary?.id]], ["experience", ["experience", internships?.id]], ["education", ["education"]],
			["projects", ["projects"]], ["skills", [skills?.id]], ["languages", ["languages"]],
			["certifications", ["certifications"]], ["achievements", [achievements?.id]],
			["interests", [interests?.id]], ["other_sections", other.map(block => block.id)],
		]);
		const order = new Set([...style.section_order, ...blocks.keys()]);
		const split = style.two_columns === true;
		const side = new Set(split ? style.sidebar_sections : []);
		const sections = (sidebar: boolean) => Array.from(order)
			.filter(key => side.has(key) === sidebar)
			.flatMap(key => blocks.get(key) ?? [])
			.filter(id => id !== undefined);
		const layout = { fullWidth: !split, main: sections(false), sidebar: sections(true) };
		data.metadata.layout.pages = [layout];
	}
	data.metadata.page = {
		...data.metadata.page,
		format: "a4",
		locale: "en-IN",
		hideSectionIcons: true,
		hideIcons: false,
	};
	data.metadata.design.colors.primary = style.accent;
	data.metadata.design.level = { ...data.metadata.design.level, type: "hidden" };
	data.metadata.typography.body = {
		...data.metadata.typography.body,
		fontFamily: style.font,
		fontWeights: ["400", "700"],
	};
	data.metadata.typography.heading = {
		...data.metadata.typography.heading,
		fontFamily: style.font,
		fontWeights: ["700"],
	};
	return data;
}
