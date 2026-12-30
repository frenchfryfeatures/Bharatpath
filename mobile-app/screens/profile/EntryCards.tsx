/**
 * Jobs, internships, projects and qualifications as they are read on Profile
 * details (2026-12-29): each a line that opens to every answer, in the words
 * and order of `entryView`. What only they read is marked.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CaretDown, CaretLeft, Plus } from 'phosphor-react-native';
import type { CareerLists } from '@/services/api/careerLists';
import { Colors } from '@/theme/tokens';
import { NEW_JOB, jobsBeside, recordsBeside } from '@/utils/careerRecords';
import { entryView, type EntryView } from '@/utils/entryView';
import { kindOf, workOrder, type EntryKind, type EntryRow } from '@/utils/quickResume';
import { DetailRows, SectionCard, type DetailRow } from './ProfileOverview';

/** `latest`: the one our team reads too, beside the rest of the profile. */
interface Shown { view: EntryView; latest: boolean }

function Entry({ entry: { view, latest }, open, onPress }: { entry: Shown; open: boolean; onPress: () => void }) {
  const Caret = open ? CaretDown : CaretLeft;
  return (
    <View style={styles.entry}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} style={({ pressed }) => [styles.head, pressed && styles.pressed]}>
        <View style={styles.fill}>
          <Text style={styles.title}>{view.title || 'Not filled in yet'}</Text>
          {/* The boxes below say it again. */}
          {!!view.detail && !open && <Text style={styles.detail}>{view.detail}</Text>}
        </View>
        <Caret size={16} color={Colors.text.muted} weight="bold" />
      </Pressable>
      {open && <View style={styles.opened}>
        {view.facts.map((fact) => (
          <View key={fact.label} style={styles.fact}>
            <Text style={styles.detail}>{fact.label}</Text>
            <Text style={styles.value}>{fact.value}</Text>
            {fact.private && <Text style={styles.private}>{latest ? 'Only you and our team' : 'Only you see this'}</Text>}
          </View>
        ))}
        {view.lines.map((line, index) => <Text key={index} style={styles.value}>{`•  ${line}`}</Text>)}
      </View>}
    </View>
  );
}

function EntryCard({ title, none, add, entries, rows = [], needed, onEdit, onAdd }: {
  title: string; none: string; add: string; entries: Shown[]; rows?: DetailRow[]; needed?: number;
  onEdit: () => void; onAdd: (key: string) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <SectionCard title={title} needed={needed} onEdit={onEdit}>
      {rows.length > 0 && <DetailRows rows={rows} onAdd={onAdd} />}
      {entries.length ? <View>{entries.map((entry, index) => <Entry key={index} entry={entry} open={open === index} onPress={() => setOpen(open === index ? null : index)} />)}</View> : <>
        <Text style={styles.detail}>{none}</Text>
        <Pressable accessibilityRole="button" onPress={onEdit} hitSlop={8} style={styles.add}><Plus size={15} color={Colors.brandAccent} weight="bold" /><Text style={styles.addText}>{add}</Text></Pressable>
      </>}
    </SectionCard>
  );
}

const CARDS: { kind: EntryKind; title: string; none: string; add: string }[] = [
  { kind: 'job', title: 'Jobs', none: 'Each place you have worked.', add: 'Add a job' },
  { kind: 'internship', title: 'Internships', none: 'Any internship, apprenticeship or articleship.', add: 'Add an internship' },
  { kind: 'project', title: 'Projects', none: 'Something you made, at college, at work or on your own.', add: 'Add a project' },
];

/** `jobRows` and `studyRows`: what is said of the work as a whole, and what is still needed. */
export function EntryCards({ lists, jobRows, studyRows, onEdit, onAdd }: {
  lists: CareerLists; jobRows: DetailRow[]; studyRows: DetailRow[];
  onEdit: (tab: 'employment' | 'education') => void; onAdd: (key: string) => void;
}) {
  const work = lists.experience as unknown as EntryRow[];
  const order = workOrder(work).map((i) => work[i]);
  const jobs = order.filter((row) => kindOf(row) === 'job');
  const paid = jobsBeside(jobs, lists.records.jobs);
  const studies = lists.education as unknown as EntryRow[];
  const courses = recordsBeside(studies, lists.records.education);
  const shown: Record<EntryKind, Shown[]> = {
    job: jobs.map((row, i) => ({ view: entryView('job', row, { record: paid[i] ?? NEW_JOB }), latest: i === 0 })),
    internship: order.filter((row) => kindOf(row) === 'internship').map((row) => ({ view: entryView('internship', row), latest: false })),
    project: (lists.projects as unknown as EntryRow[]).map((row) => ({ view: entryView('project', row), latest: false })),
  };
  const left = (rows: DetailRow[]) => rows.filter((row) => row.needed).length;
  return <>
    {CARDS.map(({ kind, ...words }) => (
      <EntryCard key={kind} {...words} entries={shown[kind]} rows={kind === 'job' ? jobRows : undefined} needed={kind === 'job' ? left(jobRows) : undefined} onEdit={() => onEdit('employment')} onAdd={onAdd} />
    ))}
    <EntryCard title="Education" none="Your highest qualification, and each degree below it." add="Add your education" rows={studyRows} needed={left(studyRows)}
      entries={studies.map((row, i) => ({ view: entryView('study', row, { record: courses[i], level: lists.study_levels[i] }), latest: i === 0 }))} onEdit={() => onEdit('education')} onAdd={onAdd} />
  </>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, gap: 2 },
  entry: { borderTopWidth: 1, borderTopColor: Colors.surface.hairline },
  head: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  pressed: { opacity: 0.6 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: Colors.navy },
  detail: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: Colors.text.muted },
  opened: { gap: 10, paddingBottom: 14 },
  fact: { gap: 1 },
  value: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.navy },
  private: { fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 17, color: Colors.brandAccent },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  addText: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.brandAccent },
});
