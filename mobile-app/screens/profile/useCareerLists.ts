/** The lists as they are kept, and as the student is changing them. */
import { useRef, useState } from 'react';
import { getCareerLists, saveCareerLists, type CareerLists, type CareerListsBody, type ResumeChoice } from '@/services/api/careerLists';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';
import type { SaveAnswers } from '@/screens/onboarding/quick/WorkSections';

const MORE = ['certifications', 'languages', 'achievements', 'interests', 'other_sections'] as const;
type Edits = CareerListsBody & { noJobYet: boolean };
/** Only what this server sent: an older one refuses a list it does not know. */
const editsOf = (lists: CareerLists): Edits => {
  const { experience, projects, education, records, team_size_managed } = lists;
  return { experience, projects, education, records, team_size_managed, ...Object.fromEntries(MORE.filter((key) => lists[key]).map((key) => [key, lists[key]])), noJobYet: false };
};

export function useCareerLists() {
  const [saved, setSaved] = useState<CareerLists | null>(null);
  const [now, setNow] = useState<Edits | null>(null);
  // Two boxes can answer before the page is drawn again.
  const latest = useRef<Edits | null>(null);
  const keep = (next: Edits | null) => { latest.current = next; setNow(next); };
  const take = (lists: CareerLists | null) => { setSaved(lists); keep(lists && editsOf(lists)); };
  const edit = (values: Partial<Edits>) => { if (latest.current) keep({ ...latest.current, ...values }); };
  const patch: SaveAnswers = (values, records) => edit({ ...(values as Partial<Edits>), ...(records ? { records } : {}) });

  const wasSaid = (section: 'experience' | 'projects' | 'education' | 'certifications' | 'languages' | 'other_sections', row: unknown) =>
    Boolean(saved?.[section]?.some((each) => JSON.stringify(each) === JSON.stringify(row)));
  return {
    saved,
    content: (now ?? {}) as unknown as ResumeBuilderContent,
    records: now?.records,
    patch,
    teamSize: now?.team_size_managed ?? null,
    setTeamSize: (team_size_managed: number | null) => edit({ team_size_managed }),
    noJobYet: now?.noJobYet ?? false,
    setNoJobYet: (noJobYet: boolean) => edit({ noJobYet }),
    changed: Boolean(saved && now && JSON.stringify(now) !== JSON.stringify(editsOf(saved))),
    /** Kept like this already: what is wrong with it stops nobody from saving something else. */
    wasSaid,
    discard: () => { if (saved) keep(editsOf(saved)); },
    load: async () => { const lists = await getCareerLists(); take(lists); return lists; },
    /** The page's own profile comes back with it. */
    save: async (choice?: ResumeChoice) => {
      if (!saved || !latest.current) return null;
      const { noJobYet, ...lists } = latest.current;
      const { profile, ...kept } = await saveCareerLists({ ...lists, expected_revision: saved.revision, ...(noJobYet ? { no_job_yet: true } : {}), ...(choice ? { resume_choice: choice } : {}) });
      take(kept);
      return profile;
    },
  };
}
export type CareerListsState = ReturnType<typeof useCareerLists>;
