"use client";

/**
 * The drill-down pages behind each strip's "View details" (2026-12-02).
 * A page lives under the section it belongs to (`/admin/disputes/analytics`,
 * ...), so whoever may open the section may open its figures, and the strip's
 * range travels with the link (`?period=30`).
 *
 * Every page reads the same endpoint as its strip: the strip's figures at
 * the top, then the day-by-day picture and the detail the strip used to fold
 * away. For the admin, the People and Companies pages also carry the
 * in-depth tabs of the Analytics page.
 */

import { useCallback, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CalendarDays } from "lucide-react";

import {
  AdminTabs,
  type AdminPageKey,
  useAdminHeader,
  useTabParam,
} from "@/features/admin/shared/layout";
import { canAccessAdminQueueTab } from "@/lib/auth/route-access";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import {
  type DayValues,
  useGetCandidatesStripQuery,
  useGetCoursesStripQuery,
  useGetDiscountsStripQuery,
  useGetDisputeStripQuery,
  useGetIntegrityStripQuery,
  useGetKybStripQuery,
  useGetLeadsStripQuery,
  useGetOrganisationsStripQuery,
  useGetSupportStripQuery,
} from "@/store/api/admin-analytics-api";

import { CollegesTab } from "./analytics-page";
import {
  BarList,
  ChartCard,
  EmptyChart,
  FigureTable,
  Funnel,
  type Series,
  StatRow,
  TrendChart,
} from "./charts";
import { EmployersTab, PeopleTab } from "./depth-tabs";
import {
  formatCount,
  formatDay,
  formatMoney,
  formatRate,
  labelFor,
} from "./format";
import { Failed, Grid, Loading } from "./parts";
import { MetaPill } from "./ui";
import {
  describeRange,
  RangePicker,
  type RangeState,
  useAnalyticsRange,
} from "./range";
import {
  candidateItems,
  courseItems,
  discountItems,
  disputeItems,
  integrityItems,
  kybItems,
  leadItems,
  leadTotals,
  organisationItems,
  supportItems,
} from "./strips";

/* ------------------------------------------------------------------------ */
/* The frame                                                                */
/* ------------------------------------------------------------------------ */

function DetailFrame({
  page,
  title,
  subtitle,
  back,
  range,
  tabs,
  children,
}: {
  readonly page: AdminPageKey;
  readonly title: string;
  readonly subtitle: string;
  readonly back: { href: string; label: string };
  /** Omitted for figures that are "right now" and take no range. */
  readonly range?: RangeState;
  readonly tabs?: ReactNode;
  readonly children: ReactNode;
}) {
  useAdminHeader(page, subtitle, { title });
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={back.href}
          className="inline-flex h-8 w-fit items-center gap-1.5 rounded-full border border-[#e7e7ea] bg-white pl-2.5 pr-3 text-[12.5px] font-medium text-[#3f3f46] transition-colors hover:bg-[#fafafa] hover:text-[#18181b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18181b]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {back.label}
        </Link>
        {range && (
          <MetaPill
            icon={CalendarDays}
            label="Showing"
            value={`${describeRange(range)}, days in IST`}
          />
        )}
      </div>
      {tabs}
      {range && <RangePicker state={range} />}
      {children}
    </div>
  );
}

/** One chart of the strip's daily series, with a total beside each. */
function DailyCard({
  title,
  subtitle,
  daily,
  series,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly daily: readonly DayValues[];
  readonly series: readonly Series[];
}) {
  const total = (key: string) =>
    daily.reduce((t, d) => t + (d.values[key] ?? 0), 0);
  return (
    <ChartCard
      title={title}
      subtitle={
        subtitle ??
        (series.length === 1
          ? `${formatCount(total(series[0].key))} in this range`
          : undefined)
      }
    >
      <TrendChart
        data={daily}
        series={series}
        format={formatCount}
        ariaLabel={`${title}, day by day`}
      />
    </ChartCard>
  );
}

function bars(items: readonly { key: string; count: number }[]) {
  return items.map((k) => ({
    key: k.key,
    label: labelFor(k.key),
    value: k.count,
  }));
}

/* ------------------------------------------------------------------------ */
/* Approvals & flags                                                        */
/* ------------------------------------------------------------------------ */

const QUEUE_TABS = ["kyb", "integrity"] as const;

export function QueueAnalyticsPage() {
  const { user } = useSessionIdentity();
  const role = user?.backendRole;
  const allowed = QUEUE_TABS.filter((t) => canAccessAdminQueueTab(role, t));
  const [tab, setTab] = useTabParam(
    allowed.length ? allowed : QUEUE_TABS,
    allowed[0] ?? "kyb",
  );
  const range = useAnalyticsRange();
  return (
    <DetailFrame
      page="queue"
      title="Approvals & flags: figures"
      subtitle="How quickly employers are approved, and what the integrity rules flag"
      back={{
        href: `/admin/queue?tab=${tab}`,
        label: "Back to approvals & flags",
      }}
      range={range}
      tabs={
        allowed.length > 1 ? (
          <AdminTabs
            tabs={allowed.map((key) => ({
              key,
              label: key === "kyb" ? "Employer approvals" : "Flags",
            }))}
            active={tab}
            onChange={setTab}
            label="Which queue"
          />
        ) : null
      }
    >
      {tab === "kyb" ? (
        <KybDetail range={range} />
      ) : (
        <IntegrityDetail range={range} />
      )}
    </DetailFrame>
  );
}

function KybDetail({ range }: { readonly range: RangeState }) {
  const { data, isLoading, error, refetch } = useGetKybStripQuery(range.range);
  if (isLoading) return <Loading />;
  if (error || !data) return <Failed error={error} retry={refetch} />;
  const decisions = [
    { key: "APPROVED", count: data.approved },
    { key: "MORE_INFO_REQUIRED", count: data.sent_back },
    { key: "REJECTED", count: data.rejected },
  ];
  return (
    <>
      <StatRow items={kybItems(data)} size="lg" />
      <Grid>
        <DailyCard
          title="Submissions"
          daily={data.daily}
          series={[{ key: "submitted", label: "Submitted" }]}
        />
        <DailyCard
          title="Decisions"
          daily={data.daily}
          series={[
            { key: "approved", label: "Approved" },
            { key: "sent_back", label: "Sent back" },
            { key: "rejected", label: "Rejected" },
          ]}
        />
      </Grid>
      <ChartCard
        title="How decisions went"
        subtitle={`${formatCount(data.auto_approved)} of the submissions were approved automatically and are not decisions here`}
      >
        <BarList
          items={bars(decisions)}
          format={formatCount}
          empty="No decisions in this range"
        />
      </ChartCard>
    </>
  );
}

function IntegrityDetail({ range }: { readonly range: RangeState }) {
  const { data, isLoading, error, refetch } = useGetIntegrityStripQuery(
    range.range,
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <Failed error={error} retry={refetch} />;
  const severity = (["HIGH", "MEDIUM", "LOW"] as const).map((k) => ({
    key: k,
    count: data.by_severity[k] ?? 0,
  }));
  return (
    <>
      <StatRow items={integrityItems(data)} size="lg" />
      <Grid>
        <DailyCard
          title="Flags raised and resolved"
          daily={data.daily}
          series={[
            { key: "raised", label: "Raised" },
            { key: "high", label: "Of them high" },
            { key: "resolved", label: "Resolved" },
          ]}
        />
        <ChartCard
          title="By severity"
          subtitle="High hides a candidate from employers until someone looks"
        >
          <BarList items={bars(severity)} format={formatCount} />
        </ChartCard>
      </Grid>
      <ChartCard
        title="By rule"
        subtitle="A rule whose flags are mostly cleared is flagging people who did nothing wrong"
      >
        <FigureTable
          columns={[
            { key: "rule", label: "Rule" },
            { key: "raised", label: "Raised", align: "right" },
            { key: "cleared", label: "Cleared", align: "right" },
            { key: "confirmed", label: "Confirmed", align: "right" },
            { key: "rate", label: "Cleared share", align: "right" },
          ]}
          rows={data.rules.map((r) => ({
            rule: labelFor(r.rule_id),
            raised: formatCount(r.raised),
            cleared: formatCount(r.cleared),
            confirmed: formatCount(r.confirmed),
            rate: formatRate(r.clear_rate),
          }))}
          empty="No flags raised in this range"
        />
      </ChartCard>
    </>
  );
}

/* ------------------------------------------------------------------------ */
/* Disputes and help requests                                               */
/* ------------------------------------------------------------------------ */

export function DisputesAnalyticsPage() {
  const range = useAnalyticsRange();
  const { data, isLoading, error, refetch } = useGetDisputeStripQuery(
    range.range,
  );
  return (
    <DetailFrame
      page="disputes"
      title="Disputes: figures"
      subtitle="What is disputed, how often, and how quickly it is settled"
      back={{ href: "/admin/disputes", label: "Back to disputes" }}
      range={range}
    >
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <Failed error={error} retry={refetch} />
      ) : (
        <>
          <StatRow items={disputeItems(data)} size="lg" />
          <Grid>
            <DailyCard
              title="Opened and closed"
              daily={data.daily}
              series={[
                { key: "opened", label: "Opened" },
                { key: "closed", label: "Closed" },
              ]}
            />
            <ChartCard title="By kind" subtitle="Disputes opened in this range">
              <BarList items={bars(data.by_kind)} format={formatCount} />
            </ChartCard>
          </Grid>
        </>
      )}
    </DetailFrame>
  );
}

export function SupportAnalyticsPage() {
  const range = useAnalyticsRange();
  const { data, isLoading, error, refetch } = useGetSupportStripQuery(
    range.range,
  );
  return (
    <DetailFrame
      page="support"
      title="Help requests: figures"
      subtitle="What people ask about and how quickly they hear back"
      back={{ href: "/admin/support", label: "Back to help requests" }}
      range={range}
    >
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <Failed error={error} retry={refetch} />
      ) : (
        <>
          <StatRow items={supportItems(data)} size="lg" />
          <Grid>
            <DailyCard
              title="Opened and closed"
              daily={data.daily}
              series={[
                { key: "opened", label: "Opened" },
                { key: "closed", label: "Closed" },
              ]}
            />
            <ChartCard
              title="What people ask about"
              subtitle="Requests opened in this range, by topic"
            >
              <BarList items={bars(data.by_topic)} format={formatCount} />
            </ChartCard>
          </Grid>
        </>
      )}
    </DetailFrame>
  );
}

/* ------------------------------------------------------------------------ */
/* People                                                                   */
/* ------------------------------------------------------------------------ */

const PEOPLE_VIEWS = ["candidates", "leads"] as const;

export function UsersAnalyticsPage() {
  const [view, setView] = useTabParamNamed("view", PEOPLE_VIEWS, "candidates");
  const range = useAnalyticsRange(view === "leads" ? 90 : 30);
  return (
    <DetailFrame
      page="users"
      title="People: figures"
      subtitle="Who candidates are, how they move from sign-up to paid, and what happens to them"
      back={{
        href: view === "leads" ? "/admin/users" : "/admin/users?tab=all",
        label: "Back to people",
      }}
      range={range}
      tabs={
        <AdminTabs
          tabs={[
            { key: "candidates", label: "Candidates in depth" },
            { key: "leads", label: "Sign-ups to paid" },
          ]}
          active={view}
          onChange={setView}
          label="Which figures"
        />
      }
    >
      {view === "leads" ? (
        <LeadsDetail range={range} />
      ) : (
        <CandidatesDetail range={range} />
      )}
    </DetailFrame>
  );
}

function CandidatesDetail({ range }: { readonly range: RangeState }) {
  const { data } = useGetCandidatesStripQuery();
  return (
    <>
      {data && (
        <section className="flex flex-col gap-2">
          <h2 className="text-[16px] font-medium text-[#18181b]">Right now</h2>
          <StatRow items={candidateItems(data)} size="lg" />
        </section>
      )}
      <PeopleTab range={range} />
    </>
  );
}

function LeadsDetail({ range }: { readonly range: RangeState }) {
  const { data, isLoading, error, refetch } = useGetLeadsStripQuery(
    range.range,
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <Failed error={error} retry={refetch} />;
  const t = leadTotals(data);
  return (
    <>
      <StatRow items={leadItems(data)} size="lg" />
      <Grid>
        <ChartCard
          title="From sign-up to paid"
          subtitle="Candidates who signed up in this range, and how far they have got"
        >
          <Funnel
            basis="first"
            stages={[
              { key: "signed", label: "Signed up", value: t.signed_up },
              { key: "profile", label: "Profile done", value: t.profile },
              { key: "cv", label: "Downloaded CV", value: t.cv },
              { key: "paid", label: "Paid", value: t.paid },
            ]}
          />
        </ChartCard>
        <DailyCard
          title="Sign-ups and subscription payments, day by day"
          subtitle="Payments by any candidate on the day, not only this range's sign-ups"
          daily={data.daily}
          series={[
            { key: "signed_up", label: "Signed up" },
            { key: "paid", label: "Subscription payments" },
          ]}
        />
      </Grid>
      <ChartCard
        title="Week by week"
        subtitle="Each row is the candidates who signed up that week, as they stand today"
      >
        <FigureTable
          columns={[
            { key: "week", label: "Week of" },
            { key: "signed", label: "Signed up", align: "right" },
            { key: "profile", label: "Profile done", align: "right" },
            { key: "cv", label: "Downloaded CV", align: "right" },
            { key: "seat", label: "College seat", align: "right" },
            { key: "paid", label: "Paid", align: "right" },
            { key: "rate", label: "Paid share", align: "right" },
          ]}
          rows={[...data.cohorts].reverse().map((c) => ({
            week: formatDay(c.week_start),
            signed: formatCount(c.signed_up),
            profile: formatCount(c.profile_complete),
            cv: formatCount(c.resume_downloaded),
            seat: formatCount(c.college_seat),
            paid: formatCount(c.paid),
            rate: formatRate(c.signed_up ? c.paid / c.signed_up : null),
          }))}
          empty="Nobody signed up in this range"
        />
      </ChartCard>
    </>
  );
}

/* ------------------------------------------------------------------------ */
/* Companies & colleges                                                     */
/* ------------------------------------------------------------------------ */

const ORG_SEGMENTS = ["employers", "institutions"] as const;

export function OrganisationsAnalyticsPage() {
  const [segment, setSegment] = useTabParamNamed(
    "segment",
    ORG_SEGMENTS,
    "employers",
  );
  const range = useAnalyticsRange();
  const { data } = useGetOrganisationsStripQuery();
  return (
    <DetailFrame
      page="organisations"
      title="Companies & colleges: figures"
      subtitle="Who the organisations are, what they post and how they use the platform"
      back={{
        href: `/admin/organisations?segment=${segment}`,
        label: "Back to companies & colleges",
      }}
      range={range}
      tabs={
        <AdminTabs
          tabs={[
            { key: "employers", label: "Employers" },
            { key: "institutions", label: "Institutions" },
          ]}
          active={segment}
          onChange={setSegment}
          label="Which organisations"
        />
      }
    >
      {data && (
        <section className="flex flex-col gap-2">
          <h2 className="text-[16px] font-medium text-[#18181b]">Right now</h2>
          <StatRow items={organisationItems(data, segment)} size="lg" />
        </section>
      )}
      {segment === "employers" ? (
        <EmployersTab range={range} />
      ) : (
        <CollegesTab range={range} />
      )}
    </DetailFrame>
  );
}

/* ------------------------------------------------------------------------ */
/* Courses                                                                  */
/* ------------------------------------------------------------------------ */

export function CoursesAnalyticsPage() {
  const range = useAnalyticsRange(90);
  const { data, isLoading, error, refetch } = useGetCoursesStripQuery(
    range.range,
  );
  const [picked, setPicked] = useState<string | null>(null);
  const active = useMemo(
    () =>
      (data?.courses ?? []).filter(
        (c) => c.purchases > 0 || c.learners_started > 0 || c.completions > 0,
      ),
    [data],
  );
  const idle = (data?.courses.length ?? 0) - active.length;
  const course = active.find((c) => c.code === picked) ?? active[0];
  return (
    <DetailFrame
      page="courses"
      title="Courses: figures"
      subtitle="Who buys each course, who finishes it, and the lesson where learners stop"
      back={{ href: "/admin/courses", label: "Back to courses" }}
      range={range}
    >
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <Failed error={error} retry={refetch} />
      ) : (
        <>
          <StatRow items={courseItems(data)} size="lg" />
          <DailyCard
            title="Bought and finished"
            daily={data.daily}
            series={[
              { key: "purchases", label: "Bought" },
              { key: "completions", label: "Finished" },
            ]}
          />
          <ChartCard
            title="Each course"
            subtitle={
              idle > 0
                ? `${formatCount(idle)} other ${idle === 1 ? "course" : "courses"} had no buyers or learners in this range`
                : "Every course with a buyer or a learner in this range"
            }
          >
            <FigureTable
              columns={[
                { key: "title", label: "Course" },
                { key: "bought", label: "Bought", align: "right" },
                { key: "started", label: "Started", align: "right" },
                { key: "finished", label: "Finished", align: "right" },
                { key: "rate", label: "Finish rate", align: "right" },
                { key: "revenue", label: "Revenue", align: "right" },
              ]}
              rows={active.map((c) => ({
                title: (
                  <button
                    type="button"
                    onClick={() => setPicked(c.code)}
                    className={`text-left font-medium hover:underline ${course?.code === c.code ? "text-[#8a5a12] underline" : "text-[#18181b]"}`}
                  >
                    {c.title}
                    <span className="ml-2 font-normal text-[#a1a1aa]">
                      {c.code}
                    </span>
                  </button>
                ),
                bought: formatCount(c.purchases),
                started: formatCount(c.learners_started),
                finished: formatCount(c.completions),
                rate: formatRate(
                  c.purchases ? c.completions / c.purchases : null,
                ),
                revenue: formatMoney(c.revenue_minor, { compact: true }),
              }))}
              empty="No course had a buyer or a learner in this range"
            />
          </ChartCard>
          {course && (
            <ChartCard
              title={`Where learners stop: ${course.title}`}
              subtitle={`${formatCount(course.learners_started)} started, ${formatCount(course.completions)} finished. Each bar is how many opened that lesson.`}
            >
              {course.lessons.length === 0 ? (
                <EmptyChart text="This course has no published lessons" />
              ) : (
                <BarList
                  items={course.lessons.map((l) => ({
                    key: l.lesson_id,
                    label: `${l.module_title}: ${l.title}`,
                    value: l.started,
                    detail: `${formatCount(l.completed)} watched to the end`,
                  }))}
                  format={(v) => `${formatCount(v)} opened`}
                  max={Math.max(course.learners_started, 1)}
                />
              )}
            </ChartCard>
          )}
        </>
      )}
    </DetailFrame>
  );
}

/* ------------------------------------------------------------------------ */
/* Discount codes                                                           */
/* ------------------------------------------------------------------------ */

export function DiscountsAnalyticsPage() {
  const range = useAnalyticsRange();
  const { data, isLoading, error, refetch } = useGetDiscountsStripQuery(
    range.range,
  );
  return (
    <DetailFrame
      page="discount-codes"
      title="Discount codes: figures"
      subtitle="How much codes give away, and whether people who used one come back"
      back={{ href: "/admin/discount-codes", label: "Back to discount codes" }}
      range={range}
    >
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <Failed error={error} retry={refetch} />
      ) : (
        <>
          <StatRow items={discountItems(data)} size="lg" />
          <Grid>
            <DailyCard
              title="Codes used"
              daily={data.daily}
              series={[{ key: "redemptions", label: "Uses" }]}
            />
            <ChartCard
              title="Most used codes"
              subtitle="Uses in this range, and what they took off"
            >
              <FigureTable
                columns={[
                  { key: "code", label: "Code" },
                  { key: "uses", label: "Uses", align: "right" },
                  { key: "off", label: "Given off", align: "right" },
                ]}
                rows={data.top_codes.map((k) => ({
                  code: <span className="font-semibold">{k.key}</span>,
                  uses: formatCount(k.count),
                  off: formatMoney(k.amount_minor ?? 0, { compact: true }),
                }))}
                empty="No code was used in this range"
              />
            </ChartCard>
          </Grid>
        </>
      )}
    </DetailFrame>
  );
}

/* ------------------------------------------------------------------------ */
/* A tab kept under its own name in the address                             */
/* ------------------------------------------------------------------------ */

/** Like `useTabParam`, under the name the list page already uses (`?view=`, `?segment=`). */
function useTabParamNamed<T extends string>(
  name: string,
  allowed: readonly T[],
  fallback: T,
): [T, (v: T) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const requested = params.get(name);
  const value = (allowed as readonly string[]).includes(requested ?? "")
    ? (requested as T)
    : fallback;
  const setValue = useCallback(
    (next: T) => {
      const query = new URLSearchParams(params.toString());
      query.set(name, next);
      router.replace(`${pathname}?${query.toString()}`, { scroll: false });
    },
    [name, params, pathname, router],
  );
  return [value, setValue];
}
