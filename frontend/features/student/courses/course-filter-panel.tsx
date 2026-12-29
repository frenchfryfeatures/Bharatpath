"use client";

import { useState } from "react";

import { FilterChips, FilterPanel, FilterSection } from "@/features/student/components/filter-panel";
import { usePresence } from "@/hooks/use-presence";
import { NO_COURSE_FILTERS, SORT_OPTIONS, STATUS_OPTIONS, type CourseFilters } from "./course-filters";

interface CourseFilterPanelProps {
  /** Keep it mounted and change this: one that is taken away has no time to leave. */
  open: boolean;
  /** The filters the list has now. */
  current: CourseFilters;
  onClose: () => void;
  onApply: (filters: CourseFilters) => void;
}

export function CourseFilterPanel(props: Readonly<CourseFilterPanelProps>) {
  const { mounted } = usePresence(props.open);
  return mounted ? <Choosing {...props} /> : null;
}

/** Begins afresh each time the panel opens, with the filters the list has then. */
function Choosing({ open, current, onClose, onApply }: Readonly<CourseFilterPanelProps>) {
  const [draft, setDraft] = useState(current);
  return (
    <FilterPanel
      open={open}
      onClose={onClose}
      onReset={() => setDraft(NO_COURSE_FILTERS)}
      onApply={() => { onApply(draft); onClose(); }}
    >
      <FilterSection title="Sort by">
        <FilterChips options={SORT_OPTIONS} value={draft.sort} onChange={(sort) => setDraft({ ...draft, sort })} />
      </FilterSection>
      <FilterSection title="Course status">
        <FilterChips options={STATUS_OPTIONS} value={draft.status} onChange={(status) => setDraft({ ...draft, status })} />
      </FilterSection>
    </FilterPanel>
  );
}
