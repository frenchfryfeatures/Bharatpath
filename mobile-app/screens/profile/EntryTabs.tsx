/**
 * The Work, Education and More tabs of Profile details: the same boxes as onboarding.
 * It stays while they move between tabs, so a half-typed salary does too, and
 * is made anew when the lists are saved: their order may have changed.
 */
import React, { useState, type MutableRefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import { BuilderScroll } from '@/components/resume-builder/BuilderFields';
import { Chip } from '@/components/ui/Chip';
import { Hint, TextBox, WantedBox } from '@/screens/onboarding/quick/QuickParts';
import { MORE_LISTS, MoreSections, type MoreList } from '@/screens/onboarding/quick/MoreSections';
import { StudySection, studyErrors, studyMistakes, useStudies } from '@/screens/onboarding/quick/StudySections';
import { WorkSection, latestJob, useWork, type OpenEntry } from '@/screens/onboarding/quick/WorkSections';
import { listError, moreErrors, type Row } from '@/screens/onboarding/resume-builder/model';
import { Colors } from '@/theme/tokens';
import { ENTRY_FIELDS } from '@/utils/entryFields';
import { jobsBeside, studiesOf } from '@/utils/careerRecords';
import { entryErrors, isBlank, kindOf, type EntryKind, type EntryRow } from '@/utils/quickResume';
import type { CareerListsState } from './useCareerLists';

export type EntryTab = 'employment' | 'education' | 'more';
export interface EntryTabsHandle {
  /** Opens what cannot be true and says which tab it is on. */
  wrong: () => EntryTab | null;
  /** Whether a salary is typed that cannot be read: it is not in their answers yet. */
  unread: () => boolean;
  /** Opens the entry the server refused. */
  show: (section: string, entry: number) => { tab: EntryTab; name: string } | null;
}
const KINDS: EntryKind[] = ['job', 'internship', 'project'];
const WHAT = { job: 'Job', internship: 'Internship', project: 'Project', study: 'Education' };
export const MAX_TEAM = 100_000;
/** The answers whose box has another name in an entry. */
const BOXES: Record<string, string> = { company_name: 'company', employment_start: 'start_date', employment_end: 'end_date', currently_employed: 'is_current', starting_year: 'start_date', passing_year: 'end_date' };
const WHOLE = ['work_status', 'experience_years', 'experience_months', 'team_size_managed'];
const boxOf = (type: 'job' | 'study', key: string) => ENTRY_FIELDS[type].find((field) => field.key === (BOXES[key] ?? key))?.asked ?? '';

/** How many answers each tab still needs, as it is being typed. `left`: what the saved profile lacks. */
export function neededOn(career: CareerListsState, never: boolean, left: { employment: number; education: number }) {
  const jobs = ((career.content.experience ?? []) as unknown as EntryRow[]).filter((row) => kindOf(row) === 'job' && !isBlank(row));
  const latest = latestJob(jobs);
  const top = studiesOf((career.content.education ?? []) as unknown as EntryRow[], career.records?.education ?? [], []).asked[0];
  return {
    employment: jobs.length ? Object.keys(entryErrors('job', jobs[latest], jobsBeside(jobs, career.records?.jobs ?? [])[latest])).length : never ? Number(!career.noJobYet) : Math.min(1, left.employment),
    education: top ? Object.keys(studyErrors(top)).length : Math.min(1, left.education),
  };
}

export function EntryTabs({ career, tab, at, never, handle, bottom, children }: {
  career: CareerListsState;
  tab: EntryTab | null;
  /** The answer they came to fill. */
  at?: string | null;
  /** They were never asked whether they have worked. */
  never: boolean;
  handle: MutableRefObject<EntryTabsHandle | null>;
  /** The room below the last line. */
  bottom?: number;
  /** Drawn after the boxes: the button that saves them. */
  children?: React.ReactNode;
}) {
  const work = useWork(career);
  const studies = useStudies(career);
  const all = [...studies.asked, ...studies.others];
  const jobs = work.rows('job');
  const latest = latestJob(jobs);
  const studyAt = tab === 'education' && at && at !== 'highest_qualification' && all.length ? 0 : null;
  const jobAt = tab === 'employment' && at && !WHOLE.includes(at) ? latest : null;
  const [entry, setEntry] = useState<OpenEntry>(jobAt === null ? null : { kind: 'job', index: jobAt });
  const [study, setStudy] = useState<number | null>(studyAt);
  const [more, setMore] = useState<{ section: MoreList; index: number } | null>(null);
  const [wanted, setWanted] = useState(jobAt !== null ? boxOf('job', at!) : studyAt !== null ? boxOf('study', at!) : '');
  const openWork = (next: OpenEntry) => { setWanted(''); setEntry(next); };
  const openStudy = (next: number | null) => { setWanted(''); setStudy(next); };

  const rowsOf = (kind: EntryKind) => (kind === 'project' ? 'projects' : 'experience') as 'projects' | 'experience';
  handle.current = {
    unread: () => jobs.some((_, index) => Boolean(work.typedPay(index))),
    wrong: () => {
      for (const kind of KINDS) {
        const index = work.rows(kind).findIndex((row, i) => Object.keys(work.mistakes(kind, i)).length && (work.typedPay(i) && kind === 'job' || !career.wasSaid(rowsOf(kind), row)));
        if (index >= 0) { openWork({ kind, index }); return 'employment'; }
      }
      const index = all.findIndex((each) => Object.keys(studyMistakes(each)).length && !career.wasSaid('education', each.row));
      if (index >= 0) { openStudy(index); return 'education'; }
      for (const section of MORE_LISTS) {
        const at = ((career.content[section] ?? []) as unknown as Row[]).findIndex((row) => Object.keys(moreErrors(section, row)).length && !career.wasSaid(section, row));
        if (at >= 0) { setMore({ section, index: at }); return 'more'; }
      }
      if ((['achievements', 'interests'] as const).some((key) => listError(key, career.content[key]))) return 'more';
      return null;
    },
    show: (section, index) => {
      const named = (type: EntryKind | 'study', place: number, row: EntryRow) => [`${WHAT[type]} ${place + 1}`, type === 'study' ? row.institution : type === 'project' ? row.name : row.company].filter(Boolean).join(', ');
      if (section === 'education') {
        const place = all.findIndex((each) => each.row === (career.content.education as unknown as EntryRow[])?.[index]);
        openStudy(place);
        return { tab: 'education', name: named('study', place, all[place]?.row ?? {}) };
      }
      if (section === 'certifications') {
        setMore({ section, index });
        return { tab: 'more', name: String(career.content.certifications?.[index]?.name || `Certification ${index + 1}`) };
      }
      const at = section === 'projects' ? { kind: 'project' as const, index } : work.find(index);
      openWork(at);
      return { tab: 'employment', name: at ? named(at.kind, at.index, work.rows(at.kind)[at.index] ?? {}) : '' };
    },
  };

  if (!tab) return null;
  // What their profile says is about the latest job and the highest study: those say what they still need.
  const errorsOf = (kind: EntryKind, index: number) => (kind === 'job' && index === latest && jobs[index] && !isBlank(jobs[index]) ? entryErrors(kind, jobs[index], work.jobs[index]) : {});
  const highest = all[0];
  return (
    <WantedBox.Provider value={wanted}>
      <BuilderScroll key={tab} bottom={bottom}>
        {tab === 'more' ? (
          <MoreSections content={career.content} patch={(values) => career.patch(values)} openAt={more} />
        ) : tab === 'education' ? (
          <StudySection title="Education" more studies={studies} open={study} setOpen={openStudy} errorsOf={(each) => (each === highest && !isBlank(each.row) ? studyErrors(each) : {})} />
        ) : KINDS.map((kind) => (
          <View key={kind} style={[styles.list, kind !== 'job' && styles.next]}>
            <WorkSection kind={kind} work={work} open={entry} setOpen={openWork} errorsOf={errorsOf} lastOne />
            {kind === 'job' && never && !jobs.length && <>
              <Chip label="I have not had a job yet" selected={career.noJobYet} onPress={() => career.setNoJobYet(!career.noJobYet)} />
              {career.noJobYet && <Hint>We will save you as a fresher. You can add a job at any time.</Hint>}
            </>}
            {kind === 'job' && <TextBox label="Largest team managed" optional value={career.teamSize === null ? '' : String(career.teamSize)} keyboardType="number-pad" maxLength={6} placeholder="e.g. 12"
              error={(career.teamSize ?? 0) > MAX_TEAM ? 'Enter a number up to 1,00,000.' : undefined} onChangeText={(typed) => { const digits = typed.replace(/\D/g, ''); career.setTeamSize(digits ? Number(digits) : null); }} />}
          </View>
        ))}
        {children}
      </BuilderScroll>
    </WantedBox.Provider>
  );
}

const styles = StyleSheet.create({
  list: { gap: 16 },
  // A line between the three lists, and no box.
  next: { paddingTop: 18, borderTopWidth: 1, borderTopColor: Colors.surface.border },
});
