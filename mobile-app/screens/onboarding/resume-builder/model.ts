import { parseResumeDate, resumeDatesOutOfOrder } from '@/utils/resumeDate';
import { indianMobileError } from '@/utils/indianMobile';
import type { ResumeBuilderContent, ResumeStyle, ResumeTemplateKey } from '@/services/api/resumeBuilder';
import type { CareerRecords } from '@/utils/careerRecords';
import { isBlank, type EntryRow } from '@/utils/quickResume';
export type BuilderDraft = {
  template_key: ResumeTemplateKey;
  content: ResumeBuilderContent;
  /** Font, accent and photo switch (2026-12-03). */
  style: ResumeStyle;
  /** The quick screen they are on (2026-12-28). Absent when the server does not say. */
  quick_step?: number | null;
  /** What each job and course holds beside the resume. Never printed on it. */
  records?: CareerRecords;
};
type StepName = 'Personal Information' | 'Experience' | 'Work' | 'Education' | 'Skills' | 'Projects' | 'More';
/** With a server from before a draft kept its jobs' records (2026-12-29). */
export const steps: readonly StepName[] = ['Personal Information', 'Experience', 'Education', 'Skills', 'Projects', 'More'];
/** Work holds jobs, internships and projects. Its entries and the studies say themselves what cannot be true. */
export const listedSteps: readonly StepName[] = ['Personal Information', 'Work', 'Education', 'Skills', 'More'];
export type Row = Record<string, unknown>;
export type Field = {
  key: string;
  label: string;
  /** What a screen reader calls it, when the label beside it is only a hint. */
  spoken?: string;
  kind?: 'long' | 'list' | 'lines' | 'date' | 'boolean' | 'email' | 'phone' | 'url' | 'city' | 'select';
  required?: boolean;
  /** A comma-separated list that offers skill names while it is typed. */
  suggestSkills?: boolean;
  /** Holds several answers until they are added, so a paste is never cut. */
  several?: boolean;
};

const LANGUAGE_PROFICIENCIES = ['Native', 'Fluent', 'Advanced', 'Intermediate', 'Basic', 'Beginner'];
/** The website's list. A level read from a CV that is not on it stays choosable. */
export function proficiencyOptions(current: string): string[] {
  const value = current.trim();
  return value && !LANGUAGE_PROFICIENCIES.includes(value) ? [value, ...LANGUAGE_PROFICIENCIES] : [...LANGUAGE_PROFICIENCIES];
}
export const sections: Record<string, {
  title: string;
  singular: string;
  fields: Field[];
}> = {
  contact_links: {
    title: 'Other links', singular: 'Link', fields: [{
      key: 'label', label: 'Link label', required: true
    }, {
      key: 'url', label: 'URL', kind: 'url', required: true
    }]
  },
  experience: {
    title: 'Experience', singular: 'Experience', fields: [
      {
        key: 'job_title', label: 'Job title', required: true
      }, {
        key: 'company', label: 'Company', required: true
      },
      { key: 'location', label: 'Location', kind: 'city' }, { key: 'employment_type', label: 'Employment type' },
      {
        key: 'start_date', label: 'Start date', kind: 'date', required: true
      }, {
        key: 'is_current', label: 'I work here now', kind: 'boolean'
      },
      {
        key: 'end_date', label: 'End date', kind: 'date', required: true
      }, {
        key: 'description', label: 'What you did', kind: 'long'
      },
      {
        key: 'highlights', label: 'Highlights (one per line)', kind: 'lines'
      }, {
        key: 'skills_used', label: 'Skills used (comma separated)', kind: 'list', suggestSkills: true
      }
    ]
  },
  education: {
    title: 'Education', singular: 'Education', fields: [
      {
        key: 'qualification', label: 'Qualification', required: true
      }, { key: 'field_of_study', label: 'Field of study' },
      {
        key: 'institution', label: 'Institution', required: true
      }, { key: 'location', label: 'Institution city', kind: 'city' },
      {
        key: 'start_date', label: 'Start date', kind: 'date', required: true
      }, {
        key: 'end_date', label: 'End or expected date', kind: 'date', required: true
      },
      { key: 'grade', label: 'Grade / percentage / CGPA' }, {
        key: 'description', label: 'Description', kind: 'long'
      }
    ]
  },
  projects: {
    title: 'Projects', singular: 'Project', fields: [
      {
        key: 'name', label: 'Project name', required: true
      }, { key: 'role', label: 'Your role' },
      {
        key: 'description', label: 'Description', kind: 'long', required: true
      }, {
        key: 'technologies', label: 'Technologies (comma separated)', kind: 'list', suggestSkills: true
      },
      {
        key: 'url', label: 'Project / GitHub URL', kind: 'url'
      }, {
        key: 'start_date', label: 'Start date', kind: 'date'
      }, {
        key: 'end_date', label: 'End date', kind: 'date'
      }
    ]
  },
  certifications: {
    title: 'Certifications', singular: 'Certification', fields: [
      {
        key: 'name', label: 'Certification name', required: true
      }, {
        key: 'issuer', label: 'Issuer', required: true
      },
      {
        key: 'issue_date', label: 'Issue date', kind: 'date', required: true
      }, {
        key: 'expiry_date', label: 'Expiry date', kind: 'date'
      },
      { key: 'credential_id', label: 'Credential ID' }, {
        key: 'url', label: 'Credential URL', kind: 'url'
      }
    ]
  },
  languages: {
    title: 'Languages', singular: 'Language', fields: [{
      key: 'name', label: 'Language', required: true
    }, {
      key: 'proficiency', label: 'Proficiency', kind: 'select', required: true
    }]
  },
  other_sections: {
    title: 'Additional information', singular: 'Section', fields: [{
      key: 'heading', label: 'Section heading', required: true
    }, {
      key: 'items', label: 'Details (one per line)', kind: 'lines'
    }]
  },
};
export const contacts: Field[] = [
  {
    key: 'email', label: 'Email', kind: 'email'
  }, {
    key: 'phone', label: 'Phone number', kind: 'phone'
  },
  ...[['linkedin', 'LinkedIn'], ['github', 'GitHub'], ['website', 'Portfolio / website'], ['behance', 'Behance'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['pinterest', 'Pinterest'], ['x_twitter', 'X / Twitter'], ['medium', 'Medium'], ['dev_to', 'DEV Community'], ['stack_overflow', 'Stack Overflow']].map(([key, label]) => ({
    key, label, kind: 'url' as const
  }))
];
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
/** How many entries the server keeps in a list, and how long each may be. */
const listLimits: Record<string, { one: string; many: string; items: number; length: number }> = {
  highlights: { one: 'highlight', many: 'highlights', items: 40, length: 5000 },
  skills_used: { one: 'skill', many: 'skills', items: 60, length: 300 },
  technologies: { one: 'technology', many: 'technologies', items: 60, length: 300 },
  items: { one: 'detail', many: 'details', items: 60, length: 5000 },
  skills: { one: 'skill', many: 'skills', items: 150, length: 300 },
  achievements: { one: 'achievement', many: 'achievements', items: 60, length: 5000 },
  interests: { one: 'interest', many: 'interests', items: 40, length: 300 },
};
export function listError(key: string, value: unknown): string | undefined {
  const limit = listLimits[key];
  if (!limit || !Array.isArray(value)) return undefined;
  if (value.some(item => String(item).length > limit.length)) return `Keep each ${limit.one} under ${limit.length} characters.`;
  return value.length > limit.items ? `You can add up to ${limit.items} ${limit.many}.` : undefined;
}
/** `relaxed`: an entry only has to say what it is. "Check your details" marks the rest instead (2026-12-28). */
export function rowErrors(section: string, row: Row, relaxed = false): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of sections[section].fields) {
    if (field.key === 'end_date' && section === 'experience' && row.is_current)
      continue;
    const value = text(row[field.key]);
    if (field.required && !value && (!relaxed || field === sections[section].fields[0]))
      errors[field.key] = `Enter ${field.label.toLowerCase()}.`;
    if (value && field.kind === 'date' && !parseResumeDate(value))
      errors[field.key] = 'Select a valid year, month or exact date.';
    if (typeof row[field.key] === 'string' && String(row[field.key]).length > (field.kind === 'long' ? 5000 : field.kind === 'url' ? 500 : 300))
      errors[field.key] = 'Please shorten this answer.';
    const tooMuch = listError(field.key, row[field.key]);
    if (tooMuch)
      errors[field.key] = tooMuch;
  }
  if(section==='other_sections'&&(!Array.isArray(row.items)||!row.items.length))errors.items='Add at least one item.';
  const startKey = section === 'certifications' ? 'issue_date' : 'start_date';
  const endKey = section === 'certifications' ? 'expiry_date' : 'end_date';
  const start = text(row[startKey]), end = text(row[endKey]);
  if (!(section === 'experience' && row.is_current) && resumeDatesOutOfOrder(start, end))
    errors[endKey] = 'The ending date must not be before the starting date.';
  return errors;
}
/** What cannot stay as it is in one of the lists beside work and studies. One left empty is only left off the resume. */
export const moreErrors = (section: string, row: Row): Record<string, string> => (isBlank(row as EntryRow) ? {} : rowErrors(section, row, section !== 'contact_links'));
export function stepErrors(step: number, content: ResumeBuilderContent, names = steps): string[] {
  const name = names[step];
  if (name === 'Personal Information') {
    const errors=text(content.full_name)?[]:['Enter your full name.'];
    if(content.contacts?.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(content.contacts.email.trim()))errors.push('Enter a valid email address.');
    const phoneError = indianMobileError(content.contacts?.phone);
    if (phoneError) errors.push(phoneError);
    for(const link of content.contacts?.others||[])errors.push(...Object.values(moreErrors('contact_links',link as unknown as Row)));
    return errors;
  }
  const keys = name === 'Experience' ? ['experience'] : name === 'Education' && names === steps ? ['education'] : name === 'Projects' ? ['projects'] : name === 'More' ? ['certifications', 'languages', 'other_sections'] : [];
  const lists = name === 'Skills' ? ['skills'] : name === 'More' ? ['achievements', 'interests'] : [];
  const tooMuch = lists.flatMap(key => listError(key, content[key as keyof ResumeBuilderContent]) ?? []);
  return tooMuch.concat(keys.flatMap(key => ((content[key as keyof ResumeBuilderContent] || []) as Row[]).flatMap((row, index) => Object.values(name === 'More' ? moreErrors(key, row) : rowErrors(key, row)).map(error => `${sections[key].singular} ${index + 1}: ${error}`))));
}
export function finalErrors(content: ResumeBuilderContent, names = steps) {
  const errors = names.flatMap((_, step) => stepErrors(step, content, names));
  const listed = names !== steps;
  if (!content.experience?.length && !content.education?.length && !content.skills?.length && !(listed && content.projects?.length))
    errors.push(listed ? 'Add a job, an internship, a project, a course or a skill first.' : 'Add at least one experience entry, education entry or skill.');
  return errors;
}

export function validationMessage(errors: string[]): string {
  const visible = errors.slice(0, 3);
  if (errors.length > visible.length) visible.push(`And ${errors.length - visible.length} more to fix.`);
  return visible.join('\n');
}
