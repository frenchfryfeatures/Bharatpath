/** The jobs, projects, studies and the rest as they are kept, and as the student is changing them. */
import { useState } from "react";

import type { StructuredResume } from "@/components/resume/structured-resume";
import type { SaveAnswers } from "@/features/student/career/use-entries";
import {
  useGetCareerListsQuery, useSaveCareerListsMutation, type CareerLists, type CareerListsBody, type SaveCareerListsRequest,
} from "./career-api";

const MORE = ["certifications", "languages", "achievements", "interests", "other_sections"] as const;
type Edits = CareerListsBody & { noJobYet: boolean };
/** Only what this server sent: an older one refuses a list it does not know. */
const editsOf = (lists: CareerLists): Edits => {
  const { experience, projects, education, records, team_size_managed } = lists;
  return { experience, projects, education, records, team_size_managed, ...Object.fromEntries(MORE.filter((key) => lists[key]).map((key) => [key, lists[key]])), noJobYet: false };
};
/** A course with nothing to specialize in is answered for them as it is opened, which is no change of theirs. */
const words = (edits: Edits) => JSON.stringify(edits, (_key, value) =>
  value && typeof value === "object" && /not applicable/i.test(String(value.specialization ?? "")) ? { ...value, specialization: "", specialization_id: null } : value);

export type CareerListName = "experience" | "projects" | "education" | "certifications" | "languages" | "other_sections";

export function useCareerLists() {
  const query = useGetCareerListsQuery();
  const [send] = useSaveCareerListsMutation();
  const answer = query.data;
  /** `from`: the answer this was made from, so that one already used, or older than a save, is not taken again. */
  const [held, setHeld] = useState<{ saved: CareerLists; now: Edits; from: unknown } | null>(null);
  const changed = Boolean(held && words(held.now) !== words(editsOf(held.saved)));
  // The browser asks again whenever they come back to the tab. A newer answer never takes the place of what they typed.
  if (answer && answer !== held?.from && !changed) setHeld({ saved: answer, now: editsOf(answer), from: answer });

  const edit = (values: Partial<Edits>) => setHeld((held) => held && { ...held, now: { ...held.now, ...values } });
  const patch: SaveAnswers = (values, records) => edit({ ...(values as Partial<Edits>), ...(records ? { records } : {}) });
  return {
    query,
    saved: held?.saved ?? null,
    content: (held?.now ?? {}) as Partial<StructuredResume>,
    records: held?.now.records,
    patch,
    teamSize: held?.now.team_size_managed ?? null,
    setTeamSize: (team_size_managed: number | null) => edit({ team_size_managed }),
    noJobYet: held?.now.noJobYet ?? false,
    setNoJobYet: (noJobYet: boolean) => edit({ noJobYet }),
    changed,
    /** Kept like this already: what is wrong with it stops nobody from saving something else. */
    wasSaid: (section: CareerListName, row: unknown) => Boolean(held?.saved[section]?.some((each) => JSON.stringify(each) === JSON.stringify(row))),
    discard: () => setHeld((held) => held && { ...held, now: editsOf(held.saved) }),
    /** The page's own profile comes back with it. */
    save: async (choice?: SaveCareerListsRequest["resume_choice"]) => {
      if (!held) return null;
      const { noJobYet, ...lists } = held.now;
      const { profile, ...saved } = await send({
        ...lists, expected_revision: held.saved.revision, ...(noJobYet ? { no_job_yet: true } : {}), ...(choice ? { resume_choice: choice } : {}),
      }).unwrap();
      setHeld({ saved, now: editsOf(saved), from: answer });
      return profile;
    },
  };
}
export type CareerListsState = ReturnType<typeof useCareerLists>;
