import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check, PencilSimple, Plus, Trash } from 'phosphor-react-native';
import { AppAlert } from '@/components/feedback/AppAlert';
import { MonthYearPicker } from '@/components/inputs/MonthYearPicker';
import { Chip } from '@/components/ui/Chip';
import { Segmented } from '@/components/ui/Segmented';
import { Colors } from '@/theme/tokens';
import {
  MIN_WORDS, asKind, blankRow, entryErrors, isBlank, kindOf, monthBefore, rowsOf, sectionOf, wordsOf,
  type EntryKind, type EntryRow, type OwnWords, type WorkSection,
} from '@/utils/quickResume';
import type { StepProps } from './AboutStep';
import type { WorkStatus } from './CareerStep';
import { CardTitle, FieldError, Hint, Label, Labelled, LinkText, QuickPage, TextBox, styles } from './QuickParts';

const KINDS = [{ value: 'job', label: 'Job' }, { value: 'internship', label: 'Internship' }, { value: 'project', label: 'Project' }] as const;
const STARTERS = ['Built', 'Improved', 'Led', 'Handled', 'Designed', 'Increased'];

type Entry = { section: WorkSection; index: number; kind: EntryKind; row: EntryRow };
type Open = { kind: EntryKind; index: number | null };

const titleOf = (entry: Entry) => String((entry.section === 'projects' ? entry.row.name : entry.row.job_title) || entry.row.company || 'this entry');

export function WorkStep({ content, patch, status, ownWords, onStatus, onBack, onNext, notSaved }: StepProps & {
  status: WorkStatus | null;
  ownWords: OwnWords[];
  onStatus: (status: WorkStatus) => Promise<boolean>;
}) {
  const usual: EntryKind = status === 'EXPERIENCED' ? 'job' : 'internship';
  const listed = (from: typeof content): Entry[] => (['experience', 'projects'] as const).flatMap((section) =>
    rowsOf(from as Record<string, unknown>, section).map((row, index) => ({ section, index, row, kind: section === 'projects' ? 'project' as const : kindOf(row) })));
  const entries = listed(content);
  // The kind is chosen, not read back while they type: "Intern" would move the form.
  const [open, setOpen] = useState<Open | null>(() =>
    entries.length > 1 ? null : { kind: entries[0]?.kind ?? usual, index: entries.length ? 0 : null });
  const [tried, setTried] = useState(false);
  const [wrong, setWrong] = useState<string>();
  const [busy, setBusy] = useState(false);

  const section = open ? sectionOf(open.kind) : 'experience';
  const row = open ? (open.index === null ? blankRow(open.kind) : rowsOf(content as Record<string, unknown>, section)[open.index] ?? blankRow(open.kind)) : {};
  const words = wordsOf(section, row, ownWords);
  const errors = tried && open ? entryErrors(open.kind, row, words) : {};

  const save = (at: WorkSection, rows: EntryRow[]) => patch({ [at]: rows } as Partial<typeof content>);
  const change = (values: EntryRow) => {
    if (!open) return;
    setWrong(undefined);
    const rows = rowsOf(content as Record<string, unknown>, section);
    if (open.index === null) {
      setOpen({ ...open, index: rows.length });
      save(section, [...rows, { ...row, ...values }]);
    } else save(section, rows.map((each, i) => (i === open.index ? { ...each, ...values } : each)));
  };
  const write = (description: string) => change((row.highlights as string[] | undefined)?.length ? { description, highlights: [] } : { description });
  const changeKind = (kind: EntryKind) => {
    if (!open || kind === open.kind) return;
    setWrong(undefined);
    if (open.index === null) { setOpen({ kind, index: null }); return; }
    const moved = asKind(row, open.kind, kind);
    const to = sectionOf(kind);
    if (to === section) { change(moved.employment_type === undefined ? { ...moved, employment_type: '' } : moved); setOpen({ ...open, kind }); return; }
    const there = rowsOf(content as Record<string, unknown>, to);
    patch({ [section]: rowsOf(content as Record<string, unknown>, section).filter((_, i) => i !== open.index), [to]: [...there, moved] } as Partial<typeof content>);
    setOpen({ kind, index: there.length });
  };
  const remove = (entry: Entry) => {
    save(entry.section, rowsOf(content as Record<string, unknown>, entry.section).filter((_, i) => i !== entry.index));
    setTried(false);
    setOpen(entries.length > 1 ? null : { kind: usual, index: null });
  };
  /** Without the forms opened and left empty; and the first entry that still lacks something is opened. */
  const checked = (): Entry[] | null => {
    const kept = entries.filter((entry) => !isBlank(entry.row));
    if (kept.length !== entries.length) {
      patch({ experience: kept.filter((e) => e.section === 'experience').map((e) => e.row), projects: kept.filter((e) => e.section === 'projects').map((e) => e.row) } as unknown as Partial<typeof content>);
      setOpen(null);
    }
    const unfinished = kept.find((entry) => Object.keys(entryErrors(entry.kind, entry.row, wordsOf(entry.section, entry.row, ownWords))).length);
    if (!unfinished) return kept;
    setTried(true);
    if (kept.length === entries.length) setOpen((now) => (now && sectionOf(now.kind) === unfinished.section && now.index === unfinished.index ? now : { kind: unfinished.kind, index: unfinished.index }));
    return null;
  };
  const add = () => {
    if (!checked()) return;
    setTried(false);
    setOpen({ kind: usual, index: null });
  };
  const next = () => {
    const kept = checked();
    if (!kept) return;
    const jobs = kept.filter((entry) => entry.kind === 'job');
    if (status === 'EXPERIENCED' && !jobs.length) {
      setWrong('Add at least one job. An internship or a project is not counted as one. If you have not had a job yet, go back and choose Fresher.');
      return;
    }
    if (status !== 'FRESHER' || !jobs.length) { onNext(); return; }
    AppAlert.alert('Was this a job?', 'You said you are a fresher. A job makes you a working professional, and we will ask a few more details about it later.', [
      { text: 'It was an internship', style: 'secondary', onPress: () => {
        save('experience', kept.filter((e) => e.section === 'experience').map((e) => (e.kind === 'job' ? asKind(e.row, 'job', 'internship') : e.row)));
        onNext();
      } },
      { text: 'Yes, a job', onPress: () => {
        setBusy(true);
        void onStatus('EXPERIENCED').then((saved) => { setBusy(false); if (saved) onNext(); });
      } },
    ], { showCloseButton: true, closeButtonLabel: 'Keep editing', stackActions: true });
  };

  const project = open?.kind === 'project';
  const left = MIN_WORDS - words.trim().length;
  const listedOthers = entries.filter((entry) => !(open && entry.section === section && entry.index === open.index) && !isBlank(entry.row));
  return (
    <QuickPage step={3} title="Your work so far" subtitle={status === 'EXPERIENCED' ? 'Start with your latest job.' : 'An internship, a project, or anything you have done.'}
      onBack={onBack} onContinue={next} busy={busy} notSaved={notSaved} skip={status === 'FRESHER' && entries.every((entry) => isBlank(entry.row)) ? onNext : undefined}>
      {listedOthers.map((entry) => (
        <View key={`${entry.section}-${entry.index}`} style={[styles.card, styles.row]}>
          <View style={styles.fill}>
            <CardTitle>{titleOf(entry)}</CardTitle>
            <Hint>{[KINDS.find((kind) => kind.value === entry.kind)?.label, entry.section === 'projects' ? entry.row.role : entry.row.company].filter(Boolean).join(' · ')}</Hint>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${titleOf(entry)}`} onPress={() => { setTried(false); setOpen({ kind: entry.kind, index: entry.index }); }} style={styles.action}><PencilSimple size={20} color={Colors.brandAccent} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${titleOf(entry)}`} onPress={() => remove(entry)} style={styles.action}><Trash size={20} color={Colors.red.fg} /></Pressable>
        </View>
      ))}
      {open && (
        <View style={styles.card}>
          <Segmented label="What was it?" options={KINDS} value={open.kind} onChange={changeKind} />
          {project ? <>
            <TextBox label="Project name" value={String(row.name ?? '')} onChangeText={(name) => change({ name })} error={errors.name} placeholder="e.g. Shop billing app" />
            <TextBox label="Your role" optional value={String(row.role ?? '')} onChangeText={(role) => change({ role })} placeholder="e.g. Built it alone" />
          </> : <>
            <TextBox label="Role" value={String(row.job_title ?? '')} onChangeText={(job_title) => change({ job_title })} error={errors.job_title} placeholder="e.g. Sales executive" />
            <TextBox label="Company" value={String(row.company ?? '')} onChangeText={(company) => change({ company })} error={errors.company} placeholder="e.g. Reliance Retail" />
            <Labelled label="Started" error={errors.start_date}>
              <MonthYearPicker dateKind="starting" value={String(row.start_date ?? '').slice(0, 7)} invalid={Boolean(errors.start_date)} onChange={(start_date) => change({ start_date })} />
            </Labelled>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(row.is_current) }} onPress={() => change(row.is_current ? { is_current: false } : { is_current: true, end_date: '' })} style={[styles.row, { minHeight: 44 }]}>
              <View style={[styles.tick, Boolean(row.is_current) && styles.ticked]}>{Boolean(row.is_current) && <Check size={15} color="#FFFFFF" weight="bold" />}</View>
              <Label>I currently work here</Label>
            </Pressable>
            {!row.is_current && <Labelled label="Ended" error={errors.end_date}>
              <MonthYearPicker dateKind="ending" after={monthBefore(row.start_date)} value={String(row.end_date ?? '').slice(0, 7)} invalid={Boolean(errors.end_date)} onChange={(end_date) => change({ end_date })} />
            </Labelled>}
          </>}
          <TextBox label="What did you do?" multiline value={words} onChangeText={write} error={errors.description}
            hint={left > 0 && words.trim() ? `${left} more characters` : 'Your own words are fine, in any language. AI turns them into resume lines.'}
            placeholder={project ? 'What it does, and which part you made' : 'e.g. Handled 40 customers a day at the billing counter'} />
          <View style={styles.chips}>
            {STARTERS.map((word) => <Chip key={word} label={word} sign="add" accessibilityLabel={`Start a line with ${word}`} onPress={() => write(words.trim() ? `${words.trimEnd()}\n${word} ` : `${word} `)} />)}
          </View>
          {open.index !== null && entries.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${titleOf({ section, index: open.index, kind: open.kind, row })}`} onPress={() => remove({ section, index: open.index as number, kind: open.kind, row })} style={[styles.row, { minHeight: 44 }]}>
            <Trash size={18} color={Colors.red.fg} /><LinkText danger>Remove</LinkText>
          </Pressable>}
        </View>
      )}
      {(!open || !isBlank(row)) && <Pressable accessibilityRole="button" onPress={add} style={[styles.row, { minHeight: 44 }]}>
        <Plus size={18} color={Colors.brandAccent} weight="bold" /><LinkText>Add another</LinkText>
      </Pressable>}
      <FieldError>{wrong}</FieldError>
    </QuickPage>
  );
}
