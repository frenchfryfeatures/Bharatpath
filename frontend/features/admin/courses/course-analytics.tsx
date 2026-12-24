"use client";

/** The Analytics tab: how far this course's learners get, and who has gone quiet. */

import { Fragment, useState } from "react";
import { ChevronDown } from "lucide-react";

import { Skeleton } from "@/components/common/loading";
import { ErrorState } from "@/components/ui";
import { SearchInput } from "@/components/ui/search-input";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import { type ColumnDef, DataTable, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarList, StatRow } from "@/features/admin/analytics/charts";
import { Chip, type Tone } from "@/features/admin/analytics/ui";
import { formatAdminDate } from "@/features/admin/shared/layout";
import { givesWay } from "@/lib/api/error-message";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { tablePagination, useCursorPagination } from "@/lib/pagination/use-cursor-pagination";
import {
  type AdminCourse,
  type CourseAnalytics,
  type CourseLearnerRow,
  type CourseLearnerSort,
  type CourseLearnerStatus,
  useGetAdminCourseAnalyticsQuery,
  useListAdminCourseLearnersQuery,
} from "@/store/api/admin-api";

import { CourseFunnel } from "./course-funnel";
import { inactivityText, passRate, statusLabel } from "./course-learners";
import { LearnerDrawer } from "./learner-drawer";

const STATUS_TONE: Record<CourseLearnerStatus, Tone> = {
  NOT_STARTED: "neutral",
  IN_PROGRESS: "info",
  STALLED: "warn",
  INACTIVE: "bad",
  COMPLETED: "good",
};
const STATUSES = Object.keys(STATUS_TONE) as CourseLearnerStatus[];
const SORTS: Array<{ value: string; label: string; sort: CourseLearnerSort; order: "asc" | "desc" }> = [
  { value: "newest", label: "Newest buyers", sort: "purchased_at", order: "desc" },
  { value: "quiet", label: "Away the longest", sort: "last_activity_at", order: "asc" },
  { value: "least", label: "Least finished", sort: "percent", order: "asc" },
  { value: "most", label: "Most finished", sort: "percent", order: "desc" },
  { value: "name", label: "Name, A to Z", sort: "full_name", order: "asc" },
];

export function StatusChip({ status }: { status: CourseLearnerStatus }) {
  return <Chip tone={STATUS_TONE[status]}>{statusLabel(status)}</Chip>;
}

export function Progress({ percent, label }: { percent: number; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-[#eceef2]">
        <div className="h-full rounded-full bg-[#2a78d6]" style={{ width: `${percent}%` }} />
      </div>
      <span className="shrink-0 whitespace-nowrap text-[12px] font-semibold tabular-nums text-[#344054]">{percent}%</span>
    </div>
  );
}

export function CourseAnalyticsTab({ course }: { course: AdminCourse }) {
  const query = useGetAdminCourseAnalyticsQuery(course.code, { refetchOnMountOrArgChange: true });
  const { currentData: data, error, isLoading, refetch } = query;
  if (isLoading) {
    return <div className="space-y-4"><Skeleton className="h-24 w-full" /><Skeleton className="h-56 w-full" /><Skeleton className="h-72 w-full" /></div>;
  }
  if (givesWay(query) || !data) return <ErrorState error={error} fallback="This course's analytics could not be loaded." onRetry={() => refetch()} />;
  return (
    <div className="min-w-0 space-y-4">
      <Totals data={data} />
      <CourseFunnel code={course.code} />
      <Lessons data={data} />
      <Assessments data={data} />
      <Learners course={course} enrolled={data.learners.enrolled} />
    </div>
  );
}

function Card({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-[#e5e8ee] bg-white p-5">
      <h3 className="text-[14px] font-semibold text-[#172033]">{title}</h3>
      <p className="mb-4 mt-0.5 text-[12px] text-[#7b8494]">{note}</p>
      {children}
    </section>
  );
}

function Totals({ data }: { data: CourseAnalytics }) {
  const { learners } = data;
  const days = data.average_days_to_complete;
  return (
    <StatRow
      items={[
        { label: "Bought it", value: String(learners.enrolled) },
        { label: "Not started", value: String(learners.not_started) },
        { label: "In progress", value: String(learners.in_progress) },
        { label: "Stalled", value: String(learners.stalled), hint: `Quiet ${data.stalled_after_days}+ days` },
        { label: "Inactive", value: String(learners.inactive), hint: `Quiet ${data.inactive_after_days}+ days` },
        { label: "Completed", value: String(learners.completed), hint: days === null ? undefined : `In ${days} day${days === 1 ? "" : "s"} on average` },
        { label: "Average finished", value: data.average_percent === null ? "–" : `${data.average_percent}%` },
      ]}
    />
  );
}

function Lessons({ data }: { data: CourseAnalytics }) {
  const enrolled = data.learners.enrolled;
  return (
    <Card title="Lesson by lesson" note="How many learners finished each video, in course order. A sudden drop is where people stop.">
      <BarList
        max={enrolled}
        empty={!data.lessons.length ? "This course has no lessons yet" : "No one has bought this course yet"}
        format={(value) => `${value} of ${enrolled}`}
        items={data.lessons.map((lesson) => ({
          key: lesson.lesson_id,
          label: `${lesson.title} · ${lesson.module_title}`,
          value: lesson.completed,
          detail: `${lesson.started} opened`,
        }))}
      />
    </Card>
  );
}

function Assessments({ data }: { data: CourseAnalytics }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!data.assessments.length) {
    return <Card title="Assessments" note="Results appear here once a published assessment is taken."><p className="py-4 text-center text-[12px] text-[#7b8494]">This course has no assessments.</p></Card>;
  }
  return (
    <TableContainer
      header={
        <div className="px-5 pb-3 pt-5">
          <h3 className="text-[14px] font-semibold text-[#172033]">Assessments</h3>
          <p className="mt-0.5 text-[12px] text-[#7b8494]">Open one to see which questions learners get wrong.</p>
        </div>
      }
    >
      <Table>
        <TableHeader>
          <tr>
            <TableHead>Assessment</TableHead>
            <TableHead>Tried it</TableHead>
            <TableHead>Passed</TableHead>
            <TableHead>Average best</TableHead>
            <TableHead>Attempts to pass</TableHead>
          </tr>
        </TableHeader>
        <TableBody>
          {data.assessments.map((item) => {
            const expanded = open === item.assessment_id;
            const attempted = item.questions.some((question) => question.attempts > 0);
            return (
              <Fragment key={item.assessment_id}>
                <TableRow>
                  <TableCell className="min-w-[260px]">
                    <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : item.assessment_id)} className="flex cursor-pointer items-center gap-2 text-left">
                      <ChevronDown size={15} className={`shrink-0 text-[#7b8494] transition-transform ${expanded ? "" : "-rotate-90"}`} />
                      <span>
                        <span className="block text-[13px] font-semibold text-[#172033]">{item.title}</span>
                        <span className="text-[11px] text-[#7b8494]">{item.status === "PUBLISHED" ? "Published" : "Draft"} · {item.required ? "Required" : "Optional"} · Pass at {item.pass_percent}%</span>
                      </span>
                    </button>
                  </TableCell>
                  <TableCell className="text-[13px] tabular-nums">{item.learners_attempted}</TableCell>
                  <TableCell className="whitespace-nowrap text-[13px] tabular-nums">{item.learners_passed} <span className="text-[#7b8494]">({passRate(item.learners_passed, item.learners_attempted)})</span></TableCell>
                  <TableCell className="text-[13px] tabular-nums">{item.average_best_percent === null ? "–" : `${item.average_best_percent}%`}</TableCell>
                  <TableCell className="text-[13px] tabular-nums">{item.average_attempts_to_pass ?? "–"}</TableCell>
                </TableRow>
                {expanded ? (
                  <tr>
                    <td colSpan={5} className="bg-[#fafbfc] px-6 py-4">
                      {attempted ? (
                        <BarList
                          max={100}
                          format={(value) => `${value}% correct`}
                          items={item.questions.filter((question) => question.correct_rate !== null).map((question) => ({
                            key: String(question.position),
                            label: `Question ${question.position}`,
                            value: question.correct_rate as number,
                            detail: `${question.attempts} answer${question.attempts === 1 ? "" : "s"}`,
                          }))}
                        />
                      ) : <p className="text-[12px] text-[#7b8494]">No one has submitted this version yet.</p>}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function Learners({ course, enrolled }: { course: AdminCourse; enrolled: number }) {
  const [statuses, setStatuses] = useState<CourseLearnerStatus[]>([]);
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState(SORTS[0].value);
  const [learner, setLearner] = useState<CourseLearnerRow | null>(null);
  const q = useDebouncedSearch(search);
  const sort = SORTS.find((item) => item.value === order) ?? SORTS[0];
  const pager = useCursorPagination([course.code, statuses.join(), q, order]);
  const { data, error, isFetching, refetch } = useListAdminCourseLearnersQuery({
    code: course.code,
    status: statuses.length ? statuses : undefined,
    q: q || undefined,
    sort: sort.sort,
    order: sort.order,
    cursor: pager.cursor,
    limit: pager.pageSize,
  }, { refetchOnMountOrArgChange: true });

  const columns: ColumnDef<CourseLearnerRow>[] = [
    {
      id: "learner",
      header: "Learner",
      cellClassName: "min-w-[220px]",
      cell: (row) => (
        <button type="button" onClick={() => setLearner(row)} className="cursor-pointer text-left">
          <span className="block text-[13px] font-semibold text-[#315c9f] hover:underline">{row.full_name ?? "No name given"}</span>
          <span className="text-[11px] text-[#7b8494]">{row.email_masked ?? row.phone_masked ?? "No contact"}</span>
        </button>
      ),
    },
    { id: "status", header: "Status", cell: (row) => <StatusChip status={row.status} /> },
    { id: "percent", header: "Finished", cell: (row) => <Progress percent={row.percent} label={`Finished by ${row.full_name ?? "this learner"}`} /> },
    { id: "lessons", header: "Videos", cellClassName: "text-[12px] tabular-nums whitespace-nowrap", cell: (row) => `${row.lessons_completed} of ${row.lessons_total}` },
    {
      id: "assessments",
      header: "Assessments",
      cellClassName: "text-[12px] tabular-nums whitespace-nowrap",
      cell: (row) => <>{row.assessments_passed} of {row.assessments_total}{row.assessments_failing ? <span className="text-[#a23b36]"> · {row.assessments_failing} not passed</span> : null}</>,
    },
    { id: "activity", header: "Activity", cellClassName: "text-[12px] whitespace-nowrap", cell: (row) => inactivityText(row.days_inactive, row.status) },
    { id: "bought", header: "Bought", cellClassName: "text-[12px] whitespace-nowrap text-[#7b8494]", cell: (row) => formatAdminDate(row.purchased_at) },
  ];
  const toggle = (status: CourseLearnerStatus) => setStatuses((old) => (old.includes(status) ? old.filter((item) => item !== status) : [...old, status]));

  return (
    <section className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h3 className="mr-auto text-[14px] font-semibold text-[#172033]">Learners</h3>
        <SearchInput value={search} maxLength={100} aria-label="Search this course's learners" placeholder="Search name, email or phone" onChange={(event) => setSearch(event.target.value)} onClear={() => setSearch("")} containerClassName="w-full sm:w-[260px]" />
        <SelectDropdown ariaLabel="Order the learners" options={SORTS} value={order} onChange={setOrder} containerClassName="w-full sm:w-[180px]" />
      </div>
      <div role="group" aria-label="Show only" className="mb-3 flex flex-wrap gap-2">
        {STATUSES.map((status) => {
          const on = statuses.includes(status);
          return (
            <button key={status} type="button" aria-pressed={on} onClick={() => toggle(status)} className={`cursor-pointer rounded-full border px-3 py-1.5 text-[12px] font-semibold ${on ? "border-[#3566b8] bg-[#edf2fa] text-[#2c5aa0]" : "border-[#dfe2e8] bg-white text-[#687182] hover:bg-[#f8f9fb]"}`}>
              {statusLabel(status)}
            </button>
          );
        })}
      </div>
      {error ? <ErrorState error={error} fallback="The learners could not be loaded." onRetry={() => refetch()} /> : (
        <DataTable<CourseLearnerRow>
          columns={columns}
          data={data?.items ?? []}
          keyExtractor={(row) => row.user_id}
          paginationMode="cursor"
          {...tablePagination(pager, data?.next_cursor)}
          itemLabel="learners"
          isLoading={isFetching}
          searching={Boolean(q || statuses.length)}
          emptyTitle={enrolled ? "No learners match" : "No one has bought this course yet"}
          emptySubtitle={enrolled ? "Try another status or search." : "Learners appear here as soon as they buy it."}
        />
      )}
      {learner ? <LearnerDrawer code={course.code} learner={learner} onClose={() => setLearner(null)} /> : null}
    </section>
  );
}
