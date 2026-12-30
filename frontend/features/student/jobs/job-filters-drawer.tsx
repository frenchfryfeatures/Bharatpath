"use client";

import { useState, type ReactNode } from "react";
import { Loader2, X } from "lucide-react";

import { CityCombobox } from "@/components/ui/city-combobox";
import { FilterBox, FilterChip, FilterChips, FilterPanel, FilterSection } from "@/features/student/components/filter-panel";
import { fieldClass } from "@/features/student/onboarding/components/ui";
import { useHeld, usePresence } from "@/hooks/use-presence";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { POPULAR_CITIES } from "@/lib/popular-cities";
import { useGetStudentJobFeedCountQuery, useGetStudentJobSkillsQuery } from "@/store/student";
import {
  has, MAX_CITIES, NO_JOB_FILTERS, SALARIES, sameFilters, toDraft, toValues, WORK_MODES, without, withSkill,
  type JobFilterDraft, type JobFilterValues,
} from "./job-filter-values";

const number = new Intl.NumberFormat("en-IN");

interface JobFiltersDrawerProps {
  /** Keep it mounted and change this: one that is taken away has no time to leave. */
  open: boolean;
  /** The filters the list has now. */
  current: JobFilterValues;
  /** The search box's text, which the list is also filtered by. */
  search: string;
  onClose: () => void;
  onApply: (filters: JobFilterValues) => void;
}

/**
 * The job filters. The line under the name and the button both say how many jobs the
 * list would hold with the choices made so far, asked with the page's own search text.
 */
export function JobFiltersDrawer(props: Readonly<JobFiltersDrawerProps>) {
  const { mounted } = usePresence(props.open);
  return mounted ? <Choosing {...props} /> : null;
}

/** Begins afresh each time the panel opens, with the filters the list has then. */
function Choosing({ open, current, search, onClose, onApply }: Readonly<JobFiltersDrawerProps>) {
  const [draft, setDraft] = useState(() => toDraft(current));
  const [cityInput, setCityInput] = useState("");
  const [skillInput, setSkillInput] = useState("");
  const [skillsFull, setSkillsFull] = useState(false);
  const update = (patch: Partial<JobFilterDraft>) => setDraft((before) => ({ ...before, ...patch }));

  // How many jobs these choices would list. The last answer stays, in its words and its
  // colour, until the next one: taken back meanwhile, both would blink at every press.
  const filters = {
    q: search.trim() || undefined,
    location: draft.cities.join(", ") || undefined,
    workMode: draft.workMode ?? undefined,
    skill: draft.skills.join(", ") || undefined,
    minSalaryMinor: draft.minSalaryMinor ?? undefined,
    verifiedOnly: draft.verifiedOnly,
    eligibleOnly: draft.qualifiedOnly || undefined,
  };
  const wanted = JSON.stringify(filters);
  const asked = useDebouncedValue(wanted, 350);
  const counting = useGetStudentJobFeedCountQuery(JSON.parse(asked) as typeof filters, { refetchOnMountOrArgChange: true });
  const busy = counting.isFetching || asked !== wanted;
  const count = useHeld(counting.isError ? "failed" : counting.data, !busy);
  const none = count === 0;
  const jobs = typeof count === "number" ? `${number.format(count)} ${count === 1 ? "job" : "jobs"}` : "";
  const subtitle = none ? "No jobs match these filters"
    : jobs ? `${jobs} ${count === 1 ? "matches" : "match"}`
      : count === "failed" ? "" : "Counting jobs…";

  // The skills live jobs ask for, so a pick always finds something.
  const typed = skillInput.trim();
  const query = useDebouncedValue(typed, 250);
  const skillOptions = useGetStudentJobSkillsQuery({ q: query || undefined, limit: 24 });
  const found = useHeld(skillOptions.isError ? "failed" : skillOptions.data, !skillOptions.isFetching && query === typed);

  const toggleCity = (label: string) => {
    const city = label.trim();
    setCityInput("");
    if (city.length < 2) return;
    setDraft((before) => {
      if (has(before.cities, city)) return { ...before, cities: without(before.cities, city) };
      return before.cities.length >= MAX_CITIES ? before : { ...before, cities: [...before.cities, city] };
    });
  };

  /** The skills with this one among them, or null, and saying why, when there is no room for it. */
  const adding = (skill: string) => {
    const skills = withSkill(draft.skills, skill);
    setSkillsFull(skills === null);
    return skills;
  };
  const addSkill = (skill: string) => {
    const skills = adding(skill);
    if (!skills) return;
    update({ skills });
    setSkillInput("");
  };
  const removeSkill = (skill: string) => {
    setSkillsFull(false);
    update({ skills: without(draft.skills, skill) });
  };

  const apply = () => {
    const skills = adding(skillInput);
    if (!skills) return;
    const next = toValues({ ...draft, skills });
    // The same filters again would only load the same list again.
    if (!sameFilters(next, toValues(toDraft(current)))) onApply(next);
    onClose();
  };
  const reset = () => {
    setDraft(toDraft(NO_JOB_FILTERS));
    setCityInput("");
    setSkillInput("");
    setSkillsFull(false);
  };

  return (
    <FilterPanel
      open={open}
      onClose={onClose}
      subtitle={subtitle}
      warn={none}
      apply={none ? "No jobs to show" : jobs ? `Show ${jobs}` : "Show jobs"}
      disabled={none}
      busy={busy}
      onReset={reset}
      onApply={apply}
    >
      <FilterSection title="Show me">
        <div>
          <CheckRow label="BharatPath verified jobs" checked={draft.verifiedOnly} onChange={(verifiedOnly) => update({ verifiedOnly })} />
          <CheckRow label="Only jobs I qualify for on BharatPath" checked={draft.qualifiedOnly} onChange={(qualifiedOnly) => update({ qualifiedOnly })} />
        </div>
      </FilterSection>

      <FilterSection title="Location">
        <CityCombobox
          dropdown
          value={cityInput}
          onChange={setCityInput}
          onSelectCity={(city) => toggleCity(city.label)}
          onEnter={() => toggleCity(cityInput)}
          popular={POPULAR_CITIES}
          chosen={draft.cities}
          ariaLabel="Location"
          placeholder="Select Indian cities"
          inputClassName={`${fieldClass} border-[#DDD6C7]`}
        />
        <Chosen label="Selected cities" items={draft.cities} onRemove={toggleCity} />
        {draft.cities.length >= MAX_CITIES && <Note>You can pick up to {MAX_CITIES} cities. Remove one to add another.</Note>}
      </FilterSection>

      <FilterSection title="Work mode">
        <FilterChips clearable options={WORK_MODES} value={draft.workMode} onChange={(workMode) => update({ workMode: workMode ?? null })} />
      </FilterSection>

      <FilterSection title="Minimum monthly salary">
        <FilterChips clearable options={SALARIES} value={draft.minSalaryMinor} onChange={(minSalaryMinor) => update({ minSalaryMinor: minSalaryMinor ?? null })} />
      </FilterSection>

      <FilterSection title="Skills">
        <FilterBox
          aria-label="Search or add skills"
          placeholder="Search or add skills (e.g. React, Python)"
          value={skillInput}
          maxLength={80}
          autoComplete="off"
          onChange={(event) => setSkillInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            addSkill(skillInput);
          }}
        >
          {skillInput && (
            <button type="button" aria-label="Clear skill search" onClick={() => setSkillInput("")} className="grid size-9 cursor-pointer place-items-center rounded-full text-[#5F6B80] transition-colors hover:text-[#0A1931] focus-visible:outline-2 focus-visible:outline-[#5F4DB2]">
              <X size={15} strokeWidth={2.5} aria-hidden="true" />
            </button>
          )}
        </FilterBox>
        <Chosen label="Selected skills" items={draft.skills} onRemove={removeSkill} />
        {skillsFull && <p role="alert" className="text-[13px] leading-[18px] text-[#8D3926]">That is as many skills as one search can carry. Remove one to add another.</p>}
        <div className="flex min-h-9 flex-wrap items-center gap-2">
          {found === undefined ? <Loader2 size={18} role="status" aria-label="Finding skills" className="animate-spin text-[#5F4DB2]" />
            : found === "failed" ? <Note>Could not load skills. You can still type one.</Note>
              : found.length === 0 ? <Note>No live job asks for that skill yet.</Note>
                : found.map((skill) => {
                  const chosen = has(draft.skills, skill);
                  return (
                    <FilterChip
                      key={skill}
                      label={skill}
                      spoken={`Skill ${skill}`}
                      chosen={chosen}
                      onPress={() => {
                        if (!chosen) return addSkill(skill);
                        removeSkill(skill);
                        setSkillInput("");
                      }}
                    />
                  );
                })}
        </div>
      </FilterSection>
    </FilterPanel>
  );
}

function CheckRow({ label, checked, onChange }: Readonly<{ label: string; checked: boolean; onChange: (checked: boolean) => void }>) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center gap-3 text-[14px] font-medium leading-5 text-[#0A1931]">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-5 shrink-0 cursor-pointer accent-[#5F4DB2]" />
      {label}
    </label>
  );
}

const Note = ({ children }: Readonly<{ children: ReactNode }>) => <p aria-live="polite" className="text-[13px] leading-[18px] text-[#5F6B80]">{children}</p>;

function Chosen({ label, items, onRemove }: Readonly<{ label: string; items: string[]; onRemove: (item: string) => void }>) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {items.map((item) => (
        <li key={item} className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#D4C7F5] bg-[#F1EAF7] py-1 pl-3 pr-1 text-[12px] font-semibold leading-[18px] text-[#4A3E8F]">
          <span className="truncate">{item}</span>
          <button type="button" onClick={() => onRemove(item)} aria-label={`Remove ${item}`} className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full transition-colors hover:bg-[#E2D6F2] focus-visible:outline-2 focus-visible:outline-[#5F4DB2]">
            <X size={13} strokeWidth={2.5} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
