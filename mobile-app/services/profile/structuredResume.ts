import type {
  ParsedStructuredResume,
  ResumeSection,
  ResumeVersionDetailResponse,
  StructuredResumeListItem,
} from '@/services/api/resume';
import type { CareerDetails } from '@/services/api/career';
import type { EntryType } from '@/utils/entryFields';
import { entryView } from '@/utils/entryView';
import { INTERNSHIP, kindOf, workOrder, type EntryRow } from '@/utils/quickResume';

const present = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const label = (key: string) =>
  key
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());

function itemText(item: StructuredResumeListItem): string {
  if (typeof item === 'string') return item.trim();
  return Object.entries(item)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => {
      const rendered = Array.isArray(value)
        ? value.filter(Boolean).join(', ')
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
      return `${label(key)}: ${rendered}`;
    })
    .join('\n');
}

const bodyForItems = (items: StructuredResumeListItem[] | null | undefined) =>
  (items ?? []).map(itemText).filter(Boolean).join('\n\n');

export function readyStructuredResume(
  details: ResumeVersionDetailResponse | null | undefined,
): ParsedStructuredResume | null {
  const status = details?.structured_status ?? details?.parsed?.structured_status;
  const structured =
    details?.structured_resume ?? details?.parsed?.structured_resume;
  if (status !== 'READY' || !structured || typeof structured !== 'object' || Array.isArray(structured)) return null;
  const listKeys = ['experience', 'education', 'skills', 'projects', 'certifications', 'languages', 'achievements', 'interests', 'other_sections'] as const;
  if (listKeys.some((key) => structured[key] != null && !Array.isArray(structured[key]))) return null;
  if (['projects', 'certifications', 'languages', 'achievements', 'interests'].some((key) =>
    (structured as Record<string, any>)[key]?.some((item: unknown) =>
      item === null || (typeof item !== 'string' && (typeof item !== 'object' || Array.isArray(item)))))) return null;
  if (structured.contacts != null && (typeof structured.contacts !== 'object' || Array.isArray(structured.contacts))) return null;
  if (structured.contacts?.others != null && !Array.isArray(structured.contacts.others)) return null;
  const stringFields = ['full_name', 'headline', 'location', 'summary'] as const;
  if (stringFields.some((key) => structured[key] != null && typeof structured[key] !== 'string')) return null;
  if (structured.contacts && Object.values(structured.contacts).some((value) =>
    value != null && !Array.isArray(value) && typeof value !== 'string')) return null;
  if (structured.contacts?.others?.some((item) =>
    !item || typeof item !== 'object' || typeof item.url !== 'string' ||
    (item.label != null && typeof item.label !== 'string'))) return null;
  if (['experience', 'education', 'other_sections'].some((key) =>
    (structured as Record<string, any>)[key]?.some((item: unknown) => !item || typeof item !== 'object' || Array.isArray(item)))) return null;
  if (structured.other_sections?.some((item) => !Array.isArray(item.items))) return null;
  if (structured.experience?.some((item) =>
    (item.highlights != null && !Array.isArray(item.highlights)) ||
    (item.skills_used != null && !Array.isArray(item.skills_used)) ||
    Object.values(item).some((value) => value != null && typeof value !== 'string' && typeof value !== 'boolean' && !Array.isArray(value)))) return null;
  if (structured.education?.some((item) =>
    Object.values(item).some((value) => value != null && typeof value !== 'string'))) return null;
  if (structured.other_sections?.some((item) =>
    typeof item.heading !== 'string' || item.items.some((entry) => entry == null))) return null;
  if (structured.skills?.some((item) => typeof item !== 'string')) return null;
  return structured;
}

/** An entry as every page names it, then what its first two lines did not say. */
function entryWords(type: EntryType, row: EntryRow, level = ''): string[] {
  const { title, detail, lines, facts } = entryView(type, row, { level });
  const more = facts.filter(({ value }) => !title.includes(value) && !detail.includes(value) && !(type === 'internship' && /^intern(ship)?$/i.test(value)));
  return [title, detail, ...lines.map((line) => `• ${line}`), ...more.map(({ label: name, value }) => `${name}: ${value}`)].filter(Boolean);
}
/** The server's own order (`professional.study_order`): the highest first, the
 * later of two at one level, and the student's own while one is unknown. */
const RANKS: Record<string, number> = { PhD: 8, 'Master’s degree': 7, 'Bachelor’s degree': 6, 'Professional Qualification': 5, 'Diploma / Polytechnic': 4, 'ITI / Vocational': 4, '12th Pass': 3, '10th Pass': 2, 'Below 10th': 1 };
function studyOrder(rows: EntryRow[], levels: string[]): number[] {
  const own = rows.map((_, i) => i);
  const rank = own.map((i) => RANKS[levels[i]] ?? 0);
  if (rank.includes(0)) return own;
  const ended = (i: number) => Number(String(rows[i].end_date ?? '').slice(0, 4)) || 0;
  return own.sort((a, b) => rank[b] - rank[a] || ended(b) - ended(a));
}
/** An older resume may hold a project as plain words. */
const asRows = (items: StructuredResumeListItem[] | null | undefined): EntryRow[] =>
  (items ?? []).map((item) => (typeof item === 'string' ? { name: item } : item) as EntryRow);

const ENTRY_LISTS: Record<string, EntryType> = { experience: 'job', projects: 'project', education: 'study' };
/** What a new resume changes on the profile. `otherwise` says anything that is not an entry. */
export function describeChange(key: string, value: unknown, otherwise: (value: unknown) => string): string {
  if (!(key in ENTRY_LISTS) || !Array.isArray(value)) return otherwise(value);
  return (value as EntryRow[]).map((row) => {
    const [title, detail = '', ...rest] = entryWords(key === 'experience' ? kindOf(row) : ENTRY_LISTS[key], row);
    return [[title, detail].filter(Boolean).join(' · '), ...rest].join('\n');
  }).filter(Boolean).join('\n') || 'None';
}

/** Turn the rich API payload into the review cards already used by mobile. */
export function structuredResumeSections(
  resume: ParsedStructuredResume,
  levels: string[] = [],
): ResumeSection[] {
  const sections: ResumeSection[] = [];
  const contacts = resume.contacts;
  const contactLines = contacts
    ? [
        contacts.email,
        contacts.phone,
        contacts.linkedin,
        contacts.github,
        contacts.behance,
        contacts.website,
        contacts.instagram,
        contacts.tiktok,
        contacts.pinterest,
        contacts.x_twitter,
        contacts.medium,
        contacts.dev_to,
        contacts.stack_overflow,
        ...(contacts.others ?? []).map(({ label: name, url }) =>
          present(name) ? `${name}: ${url}` : url,
        ),
      ].filter(present)
    : [];
  const header = [
    resume.full_name,
    resume.headline,
    resume.location,
    ...contactLines,
  ].filter(present);
  if (header.length)
    sections.push({ kind: 'header', heading: null, body: header.join('\n') });

  if (present(resume.summary))
    sections.push({ kind: 'summary', heading: 'Summary', body: resume.summary });

  const work = (resume.experience ?? []) as EntryRow[];
  const ordered = workOrder(work).map((index) => work[index]);
  const studies = (resume.education ?? []) as EntryRow[];
  const entries: [ResumeSection['kind'], string, EntryType, EntryRow[], string[]?][] = [
    ['experience', 'Experience', 'job', ordered.filter((row) => kindOf(row) === 'job')],
    ['experience', 'Internships', 'internship', ordered.filter((row) => kindOf(row) === 'internship')],
    ['projects', 'Projects', 'project', asRows(resume.projects)],
    ['education', 'Education', 'study', studyOrder(studies, levels).map((i) => studies[i]), studyOrder(studies, levels).map((i) => levels[i])],
  ];
  for (const [kind, heading, type, rows, above] of entries) {
    const body = rows.map((row, i) => entryWords(type, row, above?.[i]).join('\n')).filter(Boolean).join('\n\n');
    if (body) sections.push({ kind, heading, body });
  }

  if (resume.skills?.length)
    sections.push({
      kind: 'skills',
      heading: 'Skills',
      body: resume.skills.join(', '),
      items: resume.skills.map((text) => ({ text, unclear: false })),
    });

  const groups: Array<{
    kind: ResumeSection['kind'];
    heading: string;
    items: StructuredResumeListItem[] | null | undefined;
  }> = [
    { kind: 'certifications', heading: 'Certifications', items: resume.certifications },
    { kind: 'languages', heading: 'Languages', items: resume.languages },
    { kind: 'achievements', heading: 'Achievements', items: resume.achievements },
    { kind: 'activities', heading: 'Interests', items: resume.interests },
  ];
  for (const group of groups) {
    const body = bodyForItems(group.items);
    if (body) sections.push({ kind: group.kind, heading: group.heading, body });
  }
  for (const other of resume.other_sections ?? []) {
    const body = bodyForItems(other.items);
    if (body) {
      const heading = other.heading || 'Other';
      const lower = heading.toLowerCase();
      let kind: ResumeSection['kind'] = 'activities';
      if (lower.includes('summary') || lower.includes('profile') || lower.includes('objective')) {
        kind = 'summary';
      } else if (lower.includes('skill') || lower.includes('technology') || lower.includes('technologies')) {
        kind = 'skills';
      } else if (lower.includes('project')) {
        kind = 'projects';
      } else if (lower.includes('certif') || lower.includes('license')) {
        kind = 'certifications';
      } else if (lower.includes('language')) {
        kind = 'languages';
      } else if (lower.includes('education') || lower.includes('academic')) {
        kind = 'education';
      } else if (lower.includes('experience') || lower.includes('employment') || lower.includes('work')) {
        kind = 'experience';
      } else if (lower.includes('achievement') || lower.includes('award') || lower.includes('honor')) {
        kind = 'achievements';
      }
      sections.push({
        kind,
        heading: heading || 'Other',
        body,
      });
    }
  }
  return sections;
}

/** Every part a resume can have, in the order of the page. One with nothing in it has no `body`. */
export function everySection(found: ResumeSection[]): ResumeSection[] {
  const left = [...found];
  const parts: [ResumeSection['kind'], string | null][] = [
    ['header', null], ['summary', 'Summary'], ['experience', 'Experience'], ['experience', 'Internships'], ['projects', 'Projects'], ['education', 'Education'],
    ['skills', 'Skills'], ['certifications', 'Certifications'], ['languages', 'Languages'], ['achievements', 'Achievements'], ['activities', 'Interests'],
  ];
  const all = parts.map(([kind, heading]) => {
    const at = left.findIndex((section) => section.kind === kind && (section.heading ?? null) === heading);
    return at < 0 ? { kind, heading, body: '' } : left.splice(at, 1)[0];
  });
  return [...all, ...left];
}

/** Who they are and how to reach them, the usual ones said even when they are missing. */
export function basicRows(resume: ParsedStructuredResume): { label: string; value: string }[] {
  const contacts = resume.contacts;
  const text = (value: string | null | undefined) => (present(value) ? value.trim() : '');
  const usual = [
    ['Name', resume.full_name], ['Headline', resume.headline], ['Email', contacts?.email], ['Phone', contacts?.phone], ['City', resume.location],
    ['LinkedIn', contacts?.linkedin], ['GitHub', contacts?.github], ['Website', contacts?.website],
  ] as const;
  const rest = [
    ['Behance', contacts?.behance], ['Instagram', contacts?.instagram], ['TikTok', contacts?.tiktok], ['Pinterest', contacts?.pinterest],
    ['X / Twitter', contacts?.x_twitter], ['Medium', contacts?.medium], ['DEV Community', contacts?.dev_to], ['Stack Overflow', contacts?.stack_overflow],
    ...(contacts?.others ?? []).map(({ label, url }) => [text(label) || 'Link', url] as const),
  ] as const;
  return [...usual.map(([label, value]) => ({ label, value: text(value) })), ...rest.map(([label, value]) => ({ label, value: text(value) })).filter(({ value }) => value)];
}

const monthValue = (value: string | null | undefined): string => {
  if (!present(value)) return '';
  const match = value.match(/((?:19|20)\d{2})(?:-(0[1-9]|1[0-2]))?/);
  return match ? `${match[1]}-${match[2] || '01'}` : '';
};

const yearValue = (value: string | null | undefined): number | null => {
  if (!present(value)) return null;
  const match = value.match(/(?:19|20)\d{2}/);
  return match ? Number(match[0]) : null;
};

function experienceDuration(
  experience: NonNullable<ParsedStructuredResume['experience']>,
) {
  let totalMonths = 0;
  for (const role of experience) {
    const start = monthValue(role.start_date);
    const end = role.is_current
      ? monthValue(new Date().toISOString().slice(0, 7))
      : monthValue(role.end_date);
    if (!start || !end) continue;
    const [startYear, startMonth] = start.split('-').map(Number);
    const [endYear, endMonth] = end.split('-').map(Number);
    totalMonths += Math.max(
      0,
      (endYear - startYear) * 12 + endMonth - startMonth,
    );
  }
  return {
    experience_years: Math.floor(totalMonths / 12),
    experience_months: totalMonths % 12,
  };
}

export function sanitizeCity(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const firstPart = raw.split(/[,/|;(]/)[0] ?? '';
  const cleaned = firstPart.replace(/[^\p{L}\p{M}\s.'-]/gu, '');
  const normalized = cleaned.replace(/\s+/g, ' ').trim();
  const trimmed = normalized.replace(/^[\s.'-]+|[\s.'-]+$/gu, '').trim();
  if (!trimmed || trimmed.length > 100) return '';
  if (!/\p{L}/u.test(trimmed)) return '';
  if (!/^[\p{L}\p{M}\s.'-]+$/u.test(trimmed)) return '';
  return trimmed;
}

/** Map a READY structured resume directly into the server-driven career form. */
export function structuredResumeCareerDetails(
  resume: ParsedStructuredResume,
  current: CareerDetails,
): CareerDetails {
  const roles = resume.experience ?? [];
  // An internship alone leaves a fresher a fresher; someone who says they are
  // experienced is believed.
  const onlyInternships =
    roles.length > 0 &&
    current.work_status !== 'EXPERIENCED' &&
    roles.every((role) => INTERNSHIP.test(`${role.job_title ?? ''} ${role.employment_type ?? ''}`));
  const latestRole = onlyInternships ? undefined : roles[0];
  const education = resume.education?.[0];
  const parsed: CareerDetails = {
    phone:
      resume.contacts?.phone && /^\+[1-9]\d{7,14}$/.test(resume.contacts.phone)
        ? resume.contacts.phone
        : '',
    // The resume header describes the candidate's location. A past job or
    // school may be in a different city, so only use a role marked current as
    // a fallback when the header has no location.
    current_city: sanitizeCity(
      resume.location || (roles[0]?.is_current ? roles[0].location : '') || '',
    ),
    headline: resume.headline || resume.summary || '',
    key_skills: resume.skills ?? [],
    work_status: onlyInternships ? 'FRESHER' : latestRole ? 'EXPERIENCED' : '',
    currently_employed: latestRole
      ? latestRole.is_current
        ? 'YES'
        : 'NO'
      : '',
    company_name: latestRole?.company || '',
    job_title: latestRole?.job_title || '',
    employment_start: monthValue(latestRole?.start_date),
    employment_end: latestRole?.is_current
      ? ''
      : monthValue(latestRole?.end_date),
    highest_qualification: education?.qualification || '',
    course: education?.qualification || '',
    specialization: education?.field_of_study || '',
    institution: education?.institution || '',
    starting_year: yearValue(education?.start_date),
    passing_year: yearValue(education?.end_date),
    ...(onlyInternships
      ? { experience_years: 0, experience_months: 0, currently_employed: 'NO' }
      : roles.length
        ? experienceDuration(roles)
        : {}),
  };
  return {
    ...current,
    ...Object.fromEntries(
      Object.entries(parsed).filter(
        ([, value]) =>
          value !== '' &&
          value !== null &&
          value !== undefined &&
          (!Array.isArray(value) || value.length > 0),
      ),
    ),
  };
}
