"use client";

/** Who looked at the course, who began to pay and stopped, and who bought it.
    Each number opens the people behind it. */

import Link from "next/link";
import { useState } from "react";

import { Skeleton } from "@/components/common/loading";
import { ErrorState } from "@/components/ui";
import { SearchInput } from "@/components/ui/search-input";
import { type ColumnDef, DataTable } from "@/components/ui/table";
import { RangePicker, useAnalyticsRange } from "@/features/admin/analytics/range";
import { Chip } from "@/features/admin/analytics/ui";
import { formatAdminDate, formatAdminDateTime } from "@/features/admin/shared/layout";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { tablePagination, useCursorPagination } from "@/lib/pagination/use-cursor-pagination";
import type { AnalyticsRange } from "@/store/api/admin-analytics-api";
import {
  type CourseFunnelPerson,
  type CourseFunnelStage,
  useGetAdminCourseFunnelQuery,
  useListAdminCourseFunnelPeopleQuery,
} from "@/store/api/admin-api";

const STAGES: Array<{ stage: CourseFunnelStage; key: "viewed" | "checkout_started" | "checkout_abandoned"; label: string; hint: string; when: string }> = [
  { stage: "VIEWED", key: "viewed", label: "Looked at it", hint: "Opened the course without owning it", when: "First opened" },
  { stage: "CHECKOUT_STARTED", key: "checkout_started", label: "Began to pay", hint: "Started a checkout", when: "Last checkout" },
  { stage: "CHECKOUT_ABANDONED", key: "checkout_abandoned", label: "Left without paying", hint: "Failed or left, and not bought since", when: "Last checkout" },
];

export function CourseFunnel({ code }: { code: string }) {
  const range = useAnalyticsRange();
  const [open, setOpen] = useState<CourseFunnelStage | null>(null);
  const { data, error, isLoading, isFetching, refetch } = useGetAdminCourseFunnelQuery({ code, ...range.range }, { refetchOnMountOrArgChange: true });

  return (
    <section className="min-w-0 rounded-xl border border-[#e5e8ee] bg-white p-5">
      <div className="mb-4 flex flex-wrap items-start gap-3">
        <div className="mr-auto min-w-0">
          <h3 className="text-[14px] font-semibold text-[#172033]">From looking to buying</h3>
          <p className="mt-0.5 max-w-[560px] text-[12px] text-[#7b8494]">{data?.note ?? "How many people reached each step in these dates."}</p>
        </div>
        <RangePicker state={range} compact />
      </div>
      {error ? <ErrorState error={error} fallback="These numbers could not be loaded." onRetry={() => refetch()} /> : null}
      {isLoading ? <Skeleton className="h-24 w-full" /> : null}
      {data && !error ? (
        <div aria-busy={isFetching} className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-4 ${isFetching ? "opacity-60" : ""}`}>
          {STAGES.map(({ stage, key, label, hint }) => {
            const on = open === stage;
            return (
              <button
                key={stage}
                type="button"
                aria-expanded={on}
                onClick={() => setOpen(on ? null : stage)}
                className={`cursor-pointer rounded-lg border px-4 py-3 text-left ${on ? "border-[#3566b8] bg-[#edf2fa]" : "border-[#e5e8ee] bg-[#fafbfc] hover:bg-[#f4f6f9]"}`}
              >
                <span className="block text-[12px] text-[#687182]">{label}</span>
                <span className="mt-1 block text-[20px] font-semibold tabular-nums text-[#172033]">{data[key]}</span>
                <span className="mt-0.5 block text-[11px] text-[#7b8494]">{hint}</span>
                <span className="mt-2 block text-[11px] font-semibold text-[#315c9f]">{on ? "Hide people" : "See people"}</span>
              </button>
            );
          })}
          <div className="rounded-lg border border-[#e5e8ee] bg-[#fafbfc] px-4 py-3">
            <p className="text-[12px] text-[#687182]">Bought it</p>
            <p className="mt-1 text-[20px] font-semibold tabular-nums text-[#172033]">{data.bought}</p>
            <p className="mt-0.5 text-[11px] text-[#7b8494]">They are in the learners list below</p>
          </div>
        </div>
      ) : null}
      {open && !error ? <People key={open} code={code} stage={open} range={range.range} /> : null}
    </section>
  );
}

function People({ code, stage, range }: { code: string; stage: CourseFunnelStage; range: AnalyticsRange }) {
  const [search, setSearch] = useState("");
  const q = useDebouncedSearch(search);
  const canOpenCandidate = useMayAct("candidates.view");
  const { label, when } = STAGES.find((item) => item.stage === stage) ?? STAGES[0];
  const pager = useCursorPagination([code, stage, q, range.start ?? "", range.end ?? ""]);
  const { data, error, isFetching, refetch } = useListAdminCourseFunnelPeopleQuery({
    code,
    stage,
    ...range,
    q: q || undefined,
    cursor: pager.cursor,
    limit: pager.pageSize,
  }, { refetchOnMountOrArgChange: true });

  const columns: ColumnDef<CourseFunnelPerson>[] = [
    {
      id: "person",
      header: "Person",
      cellClassName: "min-w-[220px]",
      cell: (row) => {
        const name = row.full_name ?? "No name given";
        return (
          <>
            {canOpenCandidate
              ? <Link href={`/admin/users/${row.user_id}`} className="block text-[13px] font-semibold text-[#315c9f] hover:underline">{name}</Link>
              : <span className="block text-[13px] font-semibold text-[#172033]">{name}</span>}
            <span className="text-[11px] text-[#7b8494]">{row.email_masked ?? row.phone_masked ?? "No contact"}</span>
          </>
        );
      },
    },
    { id: "at", header: when, cellClassName: "text-[12px] whitespace-nowrap", cell: (row) => formatAdminDateTime(row.at) },
    { id: "bought", header: "Bought it", cell: (row) => <Chip tone={row.bought ? "good" : "neutral"}>{row.bought ? "Yes" : "Not yet"}</Chip> },
    { id: "nudge", header: "Last reminder", cellClassName: "text-[12px] whitespace-nowrap text-[#7b8494]", cell: (row) => (row.last_nudge_at ? formatAdminDate(row.last_nudge_at) : "None sent") },
  ];

  return (
    <div className="mt-5 min-w-0">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h4 className="mr-auto text-[13px] font-semibold text-[#172033]">{label}</h4>
        <SearchInput value={search} maxLength={100} aria-label={`Search people: ${label}`} placeholder="Search name, email or phone" onChange={(event) => setSearch(event.target.value)} onClear={() => setSearch("")} containerClassName="w-full sm:w-[260px]" />
      </div>
      {error ? <ErrorState error={error} fallback="The people could not be loaded." onRetry={() => refetch()} /> : (
        <DataTable<CourseFunnelPerson>
          columns={columns}
          data={data?.items ?? []}
          keyExtractor={(row) => row.user_id}
          paginationMode="cursor"
          {...tablePagination(pager, data?.next_cursor)}
          itemLabel="people"
          isLoading={isFetching}
          searching={Boolean(q)}
          emptyTitle={q ? "Nobody matches" : "Nobody in these dates"}
          emptySubtitle={q ? "Try another search." : "Try a longer range."}
        />
      )}
    </div>
  );
}
