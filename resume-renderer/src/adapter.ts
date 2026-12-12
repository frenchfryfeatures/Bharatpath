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

export type View = {
	name: string;
	headline: string;
	location: string;
	summary: string;
	contacts: ContactItem[];
	experience: {
		title: string;
		company: string;
		location: string;
		kind: string;
		dates: string;
		description: string;
		highlights: string[];
		skills: string;
	}[];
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

const website = (url: string, label: string) => ({ url, label, inlineLink: false });

let counter = 0;
/** Stable ids, so the same draft renders the same bytes. */
const nextId = () => `bp-${(counter++).toString(36)}`;

export function toResumeData(input: RenderInput): ResumeData {
	counter = 0;
	const { view, style } = input;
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
	s.experience.items = view.experience.map((e) => ({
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
		description: labelled("Role", p.role) + paragraphs(p.description) + labelled("Technologies", p.technologies),
	}));

	s.skills.title = heading("skills", "Skills");
	s.skills.layout = "inline";
	s.skills.items = view.skills.map((name) => ({
		id: nextId(),
		hidden: false,
		icon: "",
		name,
		proficiency: "",
		level: 0,
		keywords: [],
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

	s.interests.title = heading("interests", "Interests");
	s.interests.items = view.interests.map((name) => ({
		id: nextId(),
		hidden: false,
		icon: "",
		name,
		keywords: [],
	}));

	// Achievements and the candidate's own sections: one text block each.
	const blocks = [
		{ title: heading("achievements", "Achievements"), items: view.achievements },
		...view.other_sections.map((o) => ({ title: o.heading, items: o.items })),
	].filter((block) => block.items.some((item) => item.trim()));
	data.customSections = blocks.map((block) => ({
		id: nextId(),
		type: "summary" as const,
		title: block.title,
		icon: "",
		columns: 1,
		hidden: false,
		showHeading: true,
		keepTogether: false,
		startOnNewPage: false,
		items: [{ id: nextId(), hidden: false, content: bullets(block.items) }],
	}));

	for (const key of Object.keys(s) as (keyof typeof s)[]) {
		s[key].hidden = s[key].items.length === 0;
	}
	// Never printed: other people's names and numbers.
	s.references.items = [];
	s.references.hidden = true;

	// --- layout and look ------------------------------------------------------
	const custom = data.customSections.map((c) => c.id);
	data.metadata.template = input.template as ResumeData["metadata"]["template"];
	data.metadata.layout.pages = [
		{
			fullWidth: false,
			main: ["summary", "experience", "projects", "education", ...custom],
			sidebar: ["skills", "certifications", "languages", "interests"],
		},
	];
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
