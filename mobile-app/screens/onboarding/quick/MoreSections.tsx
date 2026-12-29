/**
 * Everything on a resume beside the jobs, studies and skills. The same boxes and
 * the same Add button in the resume builder, "Check your details" and Profile details.
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { BuilderField } from '@/components/resume-builder/BuilderFields';
import { EntryDiff, FieldDiff } from '@/components/resume-builder/DraftChanges';
import { listError, moreErrors, sections, type Row } from '@/screens/onboarding/resume-builder/model';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';
import { FieldError, Hint, ListTitle, RemoveRow, SectionTitle, Toggle, styles } from './QuickParts';

/** What the draft's changes call each list. */
const LISTED: Record<string, string> = {
  experience: 'Experience', education: 'Education', projects: 'Projects', certifications: 'Certifications', languages: 'Languages', other_sections: 'Other sections', contact_links: 'Other links',
};
const LIMITS: Record<string, number> = { experience: 40, education: 20, projects: 40, certifications: 40, languages: 20, other_sections: 20, contact_links: 20 };
const said = (value: unknown) => String(value ?? '').trim();
const lines = (value: unknown) => (Array.isArray(value) ? value.length : 0);

export function ListSection({ section, items, onChange, openAt }: {
  section: string;
  items: Row[];
  onChange: (items: Row[]) => void;
  /** Opens this entry each time it is a new one. */
  openAt?: { index: number } | null;
}) {
  const { title, singular, fields } = sections[section];
  const one = singular.toLowerCase();
  const [open, setOpen] = useState<number | null>(openAt?.index ?? null);
  useEffect(() => { if (openAt) setOpen(openAt.index); }, [openAt]);
  const full = items.length >= LIMITS[section];
  const add = () => { onChange([...items, {}]); setOpen(items.length); };
  const change = (at: number, values: Row) => onChange(items.map((row, index) => (index === at ? { ...row, ...values } : row)));
  const names = section === 'experience' ? ['Experience', 'Internships'] : [LISTED[section]];
  return (
    <View style={styles.section}>
      <ListTitle label={items.length ? `Add another ${one}` : `Add ${one}`} add={full ? undefined : add}>{title}</ListTitle>
      <FieldDiff of={names} />
      <FieldDiff titled of={names.map((name) => `${name} · Order`)} />
      {!items.length && <Hint>{`No ${title.toLowerCase()} added yet.`}</Hint>}
      {items.map((row, index) => {
        const errors = moreErrors(section, row);
        const name = said(row.job_title || row.qualification || row.name || row.heading || row.label);
        const detail = [row.company, row.institution, row.issuer, row.proficiency, row.role, section === 'contact_links' && row.url].map((value) => said(value || '')).filter(Boolean).join(' · ')
          || (lines(row.items) ? `${lines(row.items)} ${lines(row.items) === 1 ? 'line' : 'lines'}` : '');
        return (
          <EntryDiff.Provider key={index} value={{ section: LISTED[section], index }}>
            <Toggle title={name || `New ${one}`} detail={detail} problem={Object.values(errors)[0]} open={open === index} onPress={() => setOpen(open === index ? null : index)}>
              <FieldDiff of="" />
              {fields.filter((field) => !(field.key === 'end_date' && row.is_current)).map((field) => {
                // Still to be written, and not wrong: the closed line says so.
                const error = field.key === 'items' && !lines(row.items) ? undefined : errors[field.key];
                return (
                  <View key={field.key} style={styles.field}>
                    <BuilderField changes={field.key} field={{ ...field, required: false, label: field.required ? field.label : `${field.label} (optional)` }} value={row[field.key]} error={error}
                      onChange={(value) => change(index, { [field.key]: value, ...(field.key === 'is_current' && value ? { end_date: '' } : {}) })} />
                    <FieldError>{error}</FieldError>
                  </View>
                );
              })}
              <RemoveRow label={`Remove this ${one}`} onPress={() => { onChange(items.filter((_, at) => at !== index)); setOpen(null); }} />
            </Toggle>
          </EntryDiff.Provider>
        );
      })}
      {full && <Hint>{`You can add up to ${LIMITS[section]}.`}</Hint>}
    </View>
  );
}

const WRITTEN = {
  achievements: { title: 'Achievements', label: 'One on each line', kind: 'lines' },
  interests: { title: 'Interests', label: 'Separated by commas', kind: 'list' },
} as const;
type Patch = (values: Partial<ResumeBuilderContent>) => void;
/** Short lines with nothing else to say about each: one box holds them all. */
export function WrittenSection({ what, content, patch }: { what: keyof typeof WRITTEN; content: ResumeBuilderContent; patch: Patch }) {
  const { title, label, kind } = WRITTEN[what];
  return (
    <View style={styles.section}>
      <SectionTitle>{title}</SectionTitle>
      <BuilderField changes={title} field={{ key: what, label, spoken: title, kind }} value={content[what] ?? []} onChange={(value) => patch({ [what]: value as string[] })} />
      <FieldError>{listError(what, content[what])}</FieldError>
    </View>
  );
}

export type MoreList = 'certifications' | 'languages' | 'other_sections';
export const MORE_LISTS: MoreList[] = ['certifications', 'languages', 'other_sections'];
export function MoreSections({ content, patch, openAt }: { content: ResumeBuilderContent; patch: Patch; openAt?: { section: MoreList; index: number } | null }) {
  const list = (section: MoreList) => (
    <ListSection section={section} items={(content[section] ?? []) as unknown as Row[]} openAt={openAt?.section === section ? openAt : null}
      onChange={(rows) => patch({ [section]: rows } as unknown as Partial<ResumeBuilderContent>)} />
  );
  return <>
    {list('certifications')}
    {list('languages')}
    <WrittenSection what="achievements" content={content} patch={patch} />
    <WrittenSection what="interests" content={content} patch={patch} />
    {list('other_sections')}
  </>;
}
