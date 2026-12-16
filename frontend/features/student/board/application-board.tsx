"use client";

import { SelectDropdown } from "@/components/ui/select-dropdown";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Inbox,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { StudentPage } from "@/features/student/shell";
import { MonogramTile } from "@/features/student/components";
import { employerMonogram } from "@/features/student/formatters";
import type { JobApplication } from "@/features/student/types";
import { useStudentBoardInfiniteQuery } from "./board-api";
import {
  tabs,
  tabKeys,
  labels,
  stages,
  sorts,
  ranges,
  defaults,
  changeTab,
  boardDate,
  statusFor,
  dateIssue,
  chips,
  type Filters,
} from "./board-filters";

const control =
  "flex min-h-10 min-w-0 items-center gap-2 rounded-xl border border-[#E6DECF] bg-white px-3 text-sm font-medium text-[#283852] focus-within:ring-2 focus-within:ring-[#9A8CD4]";
const action =
  "inline-flex min-h-10 items-center justify-center rounded-full bg-[#5944AC] px-5 text-sm font-semibold text-white hover:bg-[#493796] disabled:opacity-50";
function Row({
  app,
  now,
  remember,
}: {
  app: JobApplication;
  now: number;
  remember: () => void;
}) {
  const s = statusFor(
    app.stage,
    app.hireConfirmation,
    app.interview?.interviewAt,
    now,
  );
  const urgent = s.key === "PENDING";
  return (
    <Link
      href={"/student/board/" + app.id}
      onClick={remember}
      prefetch={false}
      className={
        "group grid items-center gap-x-4 gap-y-2 px-4 py-4 transition-colors hover:bg-[#F8F6FF] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#5944AC] sm:px-5 lg:grid-cols-[minmax(0,1fr)_9rem_minmax(13rem,0.65fr)_1rem] " +
        (urgent ? "bg-[#FFF9EF]" : "bg-white")
      }
    >
      <div className="flex min-w-0 items-center gap-3">
        <MonogramTile tint="indigo" size={44} logoUrl={app.employerLogoUrl}>
          {employerMonogram(app.employerName)}
        </MonogramTile>
        <div className="min-w-0">
          <h3 className="break-words text-[15px] font-semibold tracking-tight text-[#0A1931] group-hover:text-[#5844AC]">
            {app.jobTitle || "Job application"}
          </h3>
          <p
            className="mt-1 truncate text-[13px] text-slate-600"
            title={app.employerName ?? undefined}
          >
            {app.employerName || "Employer"}
          </p>
        </div>
        <ChevronRight
          size={17}
          className="ml-auto shrink-0 text-slate-400 lg:hidden"
        />
      </div>
      <time
        dateTime={app.createdAt}
        className="pl-14 text-[13px] text-slate-600 lg:pl-0"
      >
        <span className="lg:hidden">Applied </span>
        {boardDate(app.createdAt)}
      </time>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-14 lg:flex-col lg:items-start lg:pl-0">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
          style={{ backgroundColor: s.bg, color: s.color }}
        >
          <span className="size-1.5 rounded-full bg-current" />
          {s.label}
        </span>
        <span
          className={
            urgent
              ? "text-[13px] font-semibold text-[#5944AC]"
              : "text-xs text-slate-600"
          }
        >
          {urgent
            ? "Review hire →"
            : s.join
              ? s.hint
              : app.hiredAt
                ? "Hired " + boardDate(app.hiredAt)
                : "Updated " + boardDate(app.updatedAt)}
        </span>
      </div>
      <ChevronRight
        className="hidden text-slate-400 group-hover:text-[#5944AC] lg:block"
        size={17}
      />
    </Link>
  );
}
function Select({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-slate-600">
      {name}
      <SelectDropdown
        ariaLabel={name}
        value={value}
        onChange={onChange}
        className="!border-[#E6DECF] !text-sm"
        containerClassName="min-w-0"
        options={Object.entries(options).map(([value, label]) => ({
          value,
          label,
        }))}
      />
    </label>
  );
}

export function ApplicationBoard() {
  const [filters, set] = useState<Filters>(() =>
    typeof window !== "undefined"
      ? (window.history.state?.studentBoard?.filters ?? defaults)
      : defaults,
  );
  const [search, type] = useState(filters.q);
  const [draft, edit] = useState<Filters | null>(null);
  const [now, tick] = useState(() => Date.now());
  const panel = useRef<HTMLDivElement>(null);
  const {
    data,
    currentData,
    isError,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    refetch,
    isFetching,
  } = useStudentBoardInfiniteQuery(filters, {
    refetchOnMountOrArgChange: true,
    refetchOnFocus: true,
  });
  const page = currentData?.pages[0];
  const metadata = page ?? data?.pages[0];
  const items = Array.from(
    new Map(
      currentData?.pages.flatMap((p) => p.items.map((i) => [i.id, i] as const)),
    ).values(),
  );
  const applied = chips(filters);
  const count = applied.filter(([key]) => key !== "q").length;
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (search === filters.q) return;
    const id = setTimeout(() => set((f) => ({ ...f, q: search })), 300);
    return () => clearTimeout(id);
  }, [search, filters.q]);
  useEffect(() => {
    if (!page) return;
    const saved = window.history.state?.studentBoard;
    if (!saved) return;
    const main = panel.current?.closest("main");
    if (main) main.scrollTop = saved.scroll;
    window.history.replaceState(
      { ...window.history.state, studentBoard: undefined },
      "",
    );
  }, [page]);
  function remember() {
    window.history.replaceState(
      {
        ...window.history.state,
        studentBoard: {
          filters,
          scroll: panel.current?.closest("main")?.scrollTop ?? 0,
        },
      },
      "",
    );
  }
  function apply(f: Filters) {
    set(f);
    type(f.q);
    edit(null);
    panel.current?.closest("main")?.scrollTo({ top: 0 });
  }
  const reset = () =>
    apply({ ...defaults, tab: filters.tab, sort: filters.sort });
  const error = draft ? dateIssue(draft) : "";
  return (
    <StudentPage className="!pt-0">
      <div ref={panel} className="mx-auto max-w-[1440px] pb-28">
        <div className="sticky top-0 z-10 bg-[#FFFCF7] pb-3 pt-2">
          <nav
            aria-label="Application views"
            className="bp-scrollbar flex gap-5 overflow-x-auto border-b border-[#E9E1D5] sm:gap-7"
          >
            {tabKeys.map((key) => {
              const selected = key === filters.tab;
              const n = metadata?.counts[key];
              return (
                <button
                  key={key}
                  aria-pressed={selected}
                  onClick={() =>
                    apply({ ...changeTab(filters, key), q: search })
                  }
                  className={
                    "flex shrink-0 items-center gap-2 border-b-2 px-0.5 py-3 text-sm font-semibold " +
                    (selected
                      ? "border-[#604AB7] text-[#503A9B]"
                      : "border-transparent text-slate-600 hover:text-[#5944AC]")
                  }
                >
                  {tabs[key]}{" "}
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-xs " +
                      (key === "ACTION" && n
                        ? "bg-orange-100 text-orange-900"
                        : selected
                          ? "bg-[#EDE7FC]"
                          : "bg-[#F2EEE7]")
                    }
                  >
                    {n ?? "–"}
                  </span>
                </button>
              );
            })}
          </nav>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <label className={control + " w-full sm:max-w-lg sm:flex-1"}>
              <Search size={17} className="text-slate-500" />
              <input
                aria-label="Search jobs or companies"
                type="search"
                maxLength={120}
                value={search}
                onChange={(e) => type(e.target.value)}
                placeholder="Search by job title or company"
                className="h-10 w-full min-w-0 outline-none"
              />
            </label>
            <button
              aria-expanded={!!draft}
              className={
                control +
                (draft || count
                  ? " !border-[#BAADE7] !bg-[#F4F0FF] !text-[#5944AC]"
                  : "")
              }
              onClick={() => edit(draft ? null : filters)}
            >
              <SlidersHorizontal size={16} />
              Filters{count ? " (" + count + ")" : ""}
              <ChevronDown size={14} />
            </button>
            <SelectDropdown
              ariaLabel="Sort applications"
              containerClassName="max-w-full sm:ml-auto !w-[198px]"
              className="!border-[#E6DECF] !text-sm"
              leading={
                <ArrowUpDown
                  size={15}
                  className="shrink-0"
                  aria-hidden="true"
                />
              }
              options={Object.entries(sorts).map(([value, label]) => ({
                value,
                label,
              }))}
              value={filters.sort}
              onChange={(sort) =>
                apply({ ...filters, q: search, sort: sort as Filters["sort"] })
              }
            />
          </div>
          {draft && (
            <form
              className="mt-3 max-h-[45vh] space-y-4 overflow-y-auto rounded-2xl border border-[#E6DECF] bg-white p-4 shadow-sm"
              onSubmit={(e) => {
                e.preventDefault();
                if (!error) apply({ ...draft, q: search });
              }}
            >
              <div className="grid gap-3 sm:grid-cols-3">
                {!!stages(draft.tab).length && (
                  <Select
                    name="Status"
                    options={{
                      "": "All statuses",
                      ...Object.fromEntries(
                        stages(draft.tab).map((s) => [s, labels[s]]),
                      ),
                    }}
                    value={draft.status}
                    onChange={(status) =>
                      edit({ ...draft, status: status as Filters["status"] })
                    }
                  />
                )}
                <Select
                  name="Company"
                  options={{
                    "": "All companies",
                    ...Object.fromEntries(
                      (metadata?.companies ?? []).map((c) => [c, c]),
                    ),
                  }}
                  value={draft.company}
                  onChange={(company) => edit({ ...draft, company })}
                />
                <Select
                  name={draft.tab === "HIRED" ? "Hired date" : "Applied date"}
                  options={ranges}
                  value={draft.range}
                  onChange={(range) =>
                    edit({ ...draft, range: range as Filters["range"] })
                  }
                />
                {draft.range === "custom" &&
                  (["start", "end"] as const).map((k) => (
                    <label
                      key={k}
                      className="text-xs font-semibold text-slate-600"
                    >
                      {k === "start" ? "From" : "Through"}
                      <input
                        className={control + " mt-1.5 w-full"}
                        type="date"
                        required
                        value={draft[k]}
                        onChange={(e) =>
                          edit({ ...draft, [k]: e.target.value })
                        }
                      />
                    </label>
                  ))}
              </div>
              {error && (
                <p role="alert" className="text-sm text-red-800">
                  {error}
                </p>
              )}
              <div className="flex items-center justify-end gap-5 text-sm font-semibold text-[#5944AC]">
                <button type="button" onClick={reset}>
                  Clear all
                </button>
                <button type="button" onClick={() => edit(null)}>
                  Cancel
                </button>
                <button className={action} disabled={!!error}>
                  Apply filters
                </button>
              </div>
            </form>
          )}
          {!!applied.length && !draft && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold text-[#5944AC]">
              {applied.map(([key, text]) => (
                <button
                  aria-label={"Remove " + text}
                  key={key}
                  className="flex max-w-full items-center gap-2 rounded-full bg-[#F0EBFC] px-3 py-1.5"
                  onClick={() => apply({ ...filters, [key]: "" })}
                >
                  <span className="truncate">{text}</span>
                  <X size={13} />
                </button>
              ))}
              <button onClick={reset}>Clear all</button>
            </div>
          )}
        </div>
        <div className="mb-3 mt-2 flex items-center justify-between gap-2">
          <h2
            aria-live="polite"
            className="text-sm font-semibold text-[#263753]"
          >
            {page
              ? page.total + " application" + (page.total === 1 ? "" : "s")
              : isError
                ? "Applications"
                : "Loading applications…"}
          </h2>
          {filters.tab === "ACTIVE" && !!metadata?.counts.ACTION && (
            <button
              onClick={() => apply({ ...defaults, tab: "ACTION" })}
              className="text-xs font-semibold text-[#91420A]"
            >
              {metadata.counts.ACTION} awaiting your response →
            </button>
          )}
        </div>
        <section
          aria-label="Applications"
          aria-busy={isFetching}
          className="overflow-hidden rounded-2xl border border-[#E6DECF] bg-white"
        >
          <div className="hidden grid-cols-[minmax(0,1fr)_9rem_minmax(13rem,0.65fr)_1rem] gap-4 border-b border-[#EDE6DA] bg-[#F8F5EF] px-5 py-3 text-xs font-semibold text-slate-600 lg:grid">
            <span>Role and company</span>
            <span>Applied on</span>
            <span>Status and activity</span>
          </div>
          <div className="divide-y divide-[#EEE8DF]">
            {items.map((app) => (
              <Row app={app} key={app.id} now={now} remember={remember} />
            ))}
          </div>
          {!page &&
            !isError &&
            Array.from({ length: 5 }, (_, i) => (
              <div
                key={i}
                className="m-4 h-14 animate-pulse rounded-xl bg-slate-50"
              />
            ))}
          {isError ? (
            <div role="alert" className="p-6 text-center text-sm">
              Couldn’t load applications.{" "}
              <button
                className="font-semibold text-[#5944AC]"
                onClick={() => refetch()}
              >
                Try again
              </button>
            </div>
          ) : page && !items.length ? (
            <div className="flex flex-col items-center gap-3 px-4 py-14 text-center">
              <Inbox className="text-[#5944AC]" />
              <h3 className="font-semibold">
                {applied.length
                  ? "No matching applications"
                  : filters.tab === "ACTION"
                    ? "You’re all caught up"
                    : page.counts.ALL
                      ? "No applications in this tab"
                      : "You haven’t applied yet"}
              </h3>
              {applied.length ? (
                <button className={action} onClick={reset}>
                  Clear filters
                </button>
              ) : page.counts.ALL ? (
                <button
                  className={action}
                  onClick={() => apply({ ...defaults, tab: "ALL" })}
                >
                  View all applications
                </button>
              ) : (
                <Link href="/student/jobs" className={action}>
                  Browse jobs
                </Link>
              )}
            </div>
          ) : null}
        </section>
        {hasNextPage && page && (
          <div className="mt-5 text-center">
            <button
              className={action}
              onClick={() => fetchNextPage()}
              disabled={isFetching}
            >
              {isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          </div>
        )}
      </div>
    </StudentPage>
  );
}
