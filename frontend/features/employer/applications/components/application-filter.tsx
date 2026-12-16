"use client";

import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { AppSelect } from "@/components/ui/app-select";

interface ApplicationFilterProps {
  value: string;
  total: number;
  loadedTotal: number;
  pageSize: number;
  hasNextPage: boolean;
  isLoadingMore: boolean;
  options: { value: string; label: string }[];
  search: string;
  isSearching: boolean;
  isLoadingMoreJobOptions: boolean;
  jobOptionsHaveMore: boolean;
  onChange: (value: string) => void;
  onSearchChange: (value: string) => void;
  onJobMenuOpenChange: (open: boolean) => void;
  onLoadMoreJobOptions: () => void;
  onLoadMore: () => void;
  /** Set when only one stage is asked for, e.g. "shortlisted". */
  stageLabel?: string;
  /** Hidden where the list on screen is not applications. */
  showStatus?: boolean;
  /** Controls at the right-hand end of the row. */
  children?: ReactNode;
}

export function ApplicationFilter({
  value,
  total,
  loadedTotal,
  pageSize,
  hasNextPage,
  isLoadingMore,
  options,
  search,
  isSearching,
  isLoadingMoreJobOptions,
  jobOptionsHaveMore,
  onChange,
  onSearchChange,
  onJobMenuOpenChange,
  onLoadMoreJobOptions,
  onLoadMore,
  stageLabel,
  showStatus = true,
  children,
}: ApplicationFilterProps) {
  const count = value === "all" ? loadedTotal : total;
  const noun = count === 1 ? "application" : "applications";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <AppSelect
          variant="employer"
          value={value}
          onChange={onChange}
          options={options}
          className="w-[222px]"
          searchable
          searchPlaceholder="Search jobs"
          onSearchChange={onSearchChange}
          isSearching={isSearching}
          loadingMessage={search.length > 0 ? "Searching..." : "Loading jobs..."}
          noOptionsMessage={search.trim() ? "No jobs match your search" : "No jobs found"}
          onOpenChange={onJobMenuOpenChange}
          hasMoreOptions={jobOptionsHaveMore}
          onLoadMoreOptions={onLoadMoreJobOptions}
          isLoadingMoreOptions={isLoadingMoreJobOptions}
        />

        {showStatus ? (
          <span
            className="text-[12px] font-medium text-[#777f90]"
            aria-live="polite"
          >
            {`${count} ${stageLabel ? `${stageLabel} ` : ""}${noun}`}
            {value === "all" ? " loaded" : " for this job loaded"}
            {hasNextPage
              ? "; more are available"
              : "; all available applications are loaded"}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
      {children}
      {hasNextPage && showStatus ? (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={isLoadingMore}
          className="
            inline-flex
            min-h-9
            items-center
            justify-center
            gap-2
            rounded-lg
            border
            border-[#d6dce5]
            bg-white
            px-3
            text-[12px]
            font-semibold
            text-[#315f9b]
            transition-colors
            hover:bg-[#f1f5fb]
            disabled:cursor-not-allowed
            disabled:opacity-60
          "
        >
          {isLoadingMore ? (
            <>
              <Loader2 aria-hidden="true" size={14} className="animate-spin" />
              Loading applicants
            </>
          ) : (
            `Load next ${pageSize}`
          )}
        </button>
      ) : null}
      </div>
    </div>
  );
}
