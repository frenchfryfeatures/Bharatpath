"use client";

import { ArrowUpDown, Search, X } from "lucide-react";

import { Dropdown, type DropdownOption } from "@/components/ui/dropdown";
import type {
  JobsApplicantsFilter,
  JobsSort,
  JobsStatusFilter,
} from "@/store/employer/jobs";

const STATUS_OPTIONS: DropdownOption<JobsStatusFilter>[] = [
  { value: "all", label: "All statuses" },
  { value: "live", label: "Live" },
  { value: "draft", label: "Draft" },
  { value: "paused", label: "Paused" },
  { value: "closed", label: "Closed" },
];

const APPLICANT_OPTIONS: DropdownOption<JobsApplicantsFilter>[] = [
  { value: "all", label: "Any applicants" },
  { value: "with", label: "With applicants" },
  { value: "without", label: "No applicants yet" },
];

const SORT_OPTIONS: DropdownOption<JobsSort>[] = [
  { value: "created_desc", label: "Newest first" },
  { value: "created_asc", label: "Oldest first" },
  { value: "title_asc", label: "Title A to Z" },
  { value: "title_desc", label: "Title Z to A" },
  { value: "applicants_desc", label: "Most applicants" },
  { value: "applicants_asc", label: "Fewest applicants" },
  { value: "pay_desc", label: "Highest pay" },
  { value: "pay_asc", label: "Lowest pay" },
];

interface JobsToolbarProps {
  search: string;
  status: JobsStatusFilter;
  location: string;
  locations: string[];
  applicants: JobsApplicantsFilter;
  sort: JobsSort;
  /** Anything differs from the default view, so there is something to clear. */
  canClear: boolean;
  onSearchChange: (value: string) => void;
  onStatusChange: (value: JobsStatusFilter) => void;
  onLocationChange: (value: string) => void;
  onApplicantsChange: (value: JobsApplicantsFilter) => void;
  onSortChange: (value: JobsSort) => void;
  onClear: () => void;
}

export function JobsToolbar({
  search,
  status,
  location,
  locations,
  applicants,
  sort,
  canClear,
  onSearchChange,
  onStatusChange,
  onLocationChange,
  onApplicantsChange,
  onSortChange,
  onClear,
}: Readonly<JobsToolbarProps>) {
  // A chosen place stays listed even if no job names it any more, so the
  // trigger never reads blank.
  const places =
    location && !locations.includes(location)
      ? [location, ...locations]
      : locations;
  const locationOptions = [
    { value: "", label: "All locations" },
    ...places.map((place) => ({ value: place, label: place })),
  ];

  return (
    <div className="grid grid-cols-2 gap-2 border-b border-[#edf0f3] px-4 py-3 sm:flex sm:flex-wrap sm:items-center sm:px-5">
      {/* The search box takes what is left, so "Clear all" appearing does not
          push a control onto a second row. */}
      <div className="relative col-span-2 sm:min-w-[180px] sm:max-w-[240px] sm:flex-1">
        <Search
          size={15}
          strokeWidth={1.8}
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#777f90]"
        />
        <input
          type="search"
          value={search}
          maxLength={100}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search by title or location"
          aria-label="Search jobs by title or location"
          className="h-9 w-full rounded-[9px] border border-[#e3e6eb] bg-white pl-9 pr-3 text-[12px] text-[#151b2b] outline-none placeholder:text-[#8a919d] focus:border-[#b7b1ee] focus:ring-2 focus:ring-[#5b4fcf]/10"
        />
      </div>

      <Dropdown
        value={status}
        options={STATUS_OPTIONS}
        onChange={onStatusChange}
        ariaLabel="Status"
        width="w-full sm:w-[140px]"
      />
      <Dropdown
        value={location}
        options={locationOptions}
        onChange={onLocationChange}
        ariaLabel="Location"
        width="w-full sm:w-[150px]"
      />
      <Dropdown
        value={applicants}
        options={APPLICANT_OPTIONS}
        onChange={onApplicantsChange}
        ariaLabel="Applicants"
        width="w-full sm:w-[150px]"
      />

      {canClear ? (
        <button
          type="button"
          onClick={onClear}
          className="order-last col-span-2 inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold text-[#315f9b] hover:bg-[#f1f5fb] sm:order-none sm:col-span-1"
        >
          <X size={13} aria-hidden="true" />
          Clear all
        </button>
      ) : null}

      <Dropdown
        value={sort}
        options={SORT_OPTIONS}
        onChange={onSortChange}
        ariaLabel="Sort jobs"
        leading={
          <ArrowUpDown
            size={13}
            aria-hidden="true"
            className="shrink-0 text-[#6c7482]"
          />
        }
        width="w-full sm:ml-auto sm:w-[170px]"
      />
    </div>
  );
}
