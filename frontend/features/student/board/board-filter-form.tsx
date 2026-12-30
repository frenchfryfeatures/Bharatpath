"use client";

import { useId, useState } from "react";

import { AppSelect } from "@/components/ui/app-select";
import { FilterBox, FilterChips, FilterPanel, FilterSection } from "@/features/student/components/filter-panel";
import { selectFieldClass } from "@/features/student/onboarding/components/ui";
import { usePresence } from "@/hooks/use-presence";
import { dateIssue, defaults, labels, ranges, sorts, stages, type Filters } from "./board-filters";

interface BoardFilterFormProps {
  /** Keep it mounted and change this: one that is taken away has no time to leave. */
  open: boolean;
  /** The filters the list has now. */
  current: Filters;
  companies: readonly string[];
  onClose: () => void;
  onApply: (filters: Filters) => void;
}

/** More names than this are searched for in a list, and not read through. */
const MANY_COMPANIES = 12;

/** What the applications are sorted and filtered by, as in the app. */
export function BoardFilterForm(props: Readonly<BoardFilterFormProps>) {
  const { mounted } = usePresence(props.open);
  return mounted ? <Choosing {...props} /> : null;
}

/** The choice that filters nothing comes first: an object puts "7" and "30" before "". */
const inOrder = <T extends string>(words: Record<T, string>) =>
  (Object.entries(words) as [T, string][])
    .sort(([a], [b]) => Number(b === "") - Number(a === ""))
    .map(([value, label]) => ({ value, label }));

/** Begins afresh each time the panel opens, with the filters the list has then. */
function Choosing({ open, current, companies, onClose, onApply }: Readonly<BoardFilterFormProps>) {
  const [draft, setDraft] = useState(current);
  const update = (patch: Partial<Filters>) => setDraft((before) => ({ ...before, ...patch }));
  const issueId = useId();
  const issue = dateIssue(draft);
  const statuses = stages(draft.tab);
  const names = [{ value: "", label: "All companies" }, ...companies.map((name) => ({ value: name, label: name }))];

  const apply = () => {
    // The same filters again would only load the same list again.
    const changed = (Object.keys(defaults) as (keyof Filters)[]).some((key) => draft[key] !== current[key]);
    if (changed) onApply(draft);
    onClose();
  };

  return (
    <FilterPanel
      open={open}
      onClose={onClose}
      onReset={() => setDraft({ ...defaults, tab: draft.tab, q: draft.q })}
      onApply={apply}
      disabled={!!issue}
    >
      <FilterSection title="Sort by">
        <FilterChips options={inOrder(sorts)} value={draft.sort} onChange={(sort) => update({ sort })} />
      </FilterSection>
      {statuses.length > 0 && (
        <FilterSection title="Status">
          <FilterChips<Filters["status"]>
            options={[{ value: "", label: "All statuses" }, ...statuses.map((value) => ({ value, label: labels[value] }))]}
            value={draft.status}
            onChange={(status) => update({ status })}
          />
        </FilterSection>
      )}
      <FilterSection title={draft.tab === "HIRED" ? "Hired date" : "Applied date"}>
        <FilterChips options={inOrder(ranges)} value={draft.range} onChange={(range) => update({ range })} />
        {draft.range === "custom" && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {(["start", "end"] as const).map((key) => (
                <label key={key} className="flex min-w-0 flex-col gap-1.5 text-[13px] font-medium leading-[18px] text-[#3A4761]">
                  {key === "start" ? "From" : "Through"}
                  <FilterBox
                    type="date"
                    className="min-w-0"
                    value={draft[key]}
                    aria-describedby={issue ? issueId : undefined}
                    onChange={(event) => update({ [key]: event.target.value })}
                  />
                </label>
              ))}
            </div>
            {issue && <p id={issueId} aria-live="polite" className="text-[13px] leading-[18px] text-[#8D3926]">{issue}</p>}
          </>
        )}
      </FilterSection>
      <FilterSection title="Company">
        {companies.length > MANY_COMPANIES ? (
          <AppSelect
            variant="student"
            portal
            menuPlacement="auto"
            searchable
            searchPlaceholder="Search companies"
            ariaLabel="Company"
            className={selectFieldClass}
            options={names}
            value={draft.company}
            onChange={(company) => update({ company })}
          />
        ) : (
          <FilterChips options={names} value={draft.company} onChange={(company) => update({ company })} />
        )}
      </FilterSection>
    </FilterPanel>
  );
}
