"use client";

/**
 * The metric strips on the other console pages (2026-12-01): a few figures
 * above each page's list, about the work that page is for. Each strip asks
 * its own endpoint, gated by the same capability as the page's list, and
 * renders nothing for a role that may not hold it -- the sets below are
 * held equal to `admin.domain.CONSOLE_ROLES`.
 *
 * Counts, rates, durations and money only; nobody is named.
 */

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { ADMIN_STYLE } from "@/features/admin/shared/layout";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import {
  type AnalyticsRange,
  useGetCandidatesStripQuery,
  useGetCoursesStripQuery,
  useGetDiscountsStripQuery,
  useGetDisputeStripQuery,
  useGetIntegrityStripQuery,
  useGetKybStripQuery,
  useGetLeadsStripQuery,
  useGetOrganisationsStripQuery,
  useGetPulseStripQuery,
  useGetSupportStripQuery,
} from "@/store/api/admin-analytics-api";

import { BarList, FigureTable, StatRow } from "./charts";
import {
  formatChange,
  formatCount,
  formatDay,
  formatHours,
  formatMinutes,
  formatMoney,
  formatRate,
  labelFor,
} from "./format";
import { istToday } from "./range";

/* ------------------------------------------------------------------------ */
/* Who sees which strip (held equal to admin.domain.CONSOLE_ROLES)          */
/* ------------------------------------------------------------------------ */

const ADMIN = "PLATFORM_ADMIN";
const STRIP_ROLES = {
  analytics: [ADMIN],
  dashboard: [ADMIN, "KYB_REVIEWER", "INTEGRITY_REVIEWER", "SUPPORT_AGENT"],
  kyb: [ADMIN, "KYB_REVIEWER"],
  integrity: [ADMIN, "INTEGRITY_REVIEWER"],
  disputes: [ADMIN, "SUPPORT_AGENT"],
  support: [ADMIN, "SUPPORT_AGENT"],
  sales_leads: [ADMIN, "SUPPORT_AGENT"],
  tenants: [ADMIN, "KYB_REVIEWER", "SUPPORT_AGENT"],
  candidate_drilldown: [ADMIN, "SUPPORT_AGENT", "INTEGRITY_REVIEWER"],
  courses: [ADMIN],
  discounts_read: [ADMIN, "SUPPORT_AGENT"],
} as const satisfies Record<string, readonly string[]>;
type StripCapability = keyof typeof STRIP_ROLES;

function useCan(capability: StripCapability): boolean {
  const { user } = useSessionIdentity();
  const role = user?.backendRole;
  return Boolean(role && (STRIP_ROLES[capability] as readonly string[]).includes(role));
}

/* ------------------------------------------------------------------------ */
/* The frame every strip shares                                             */
/* ------------------------------------------------------------------------ */

const STRIP_DAYS = [7, 30, 90] as const;
type StripDays = (typeof STRIP_DAYS)[number];

function minusDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
}

/** A strip's own range: kept in the component, so it never fights the page's filters in the address. */
function useStripRange(initial: StripDays = 30): [StripDays, (d: StripDays) => void, AnalyticsRange] {
  const [days, setDays] = useState<StripDays>(initial);
  const range = useMemo(() => {
    const today = istToday();
    return { start: minusDays(today, days - 1), end: today };
  }, [days]);
  return [days, setDays, range];
}

function DayPills({ days, onChange }: { readonly days: StripDays; readonly onChange: (d: StripDays) => void }) {
  return (
    <div className="inline-flex rounded-lg border border-[#dfe2e8] bg-white p-0.5" role="group" aria-label="Period">
      {STRIP_DAYS.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          aria-pressed={days === n}
          className={`rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${
            days === n ? "bg-[#eef0ff] text-[#385da8]" : "text-[#687182] hover:text-[#172033]"
          }`}
        >
          {n}d
        </button>
      ))}
    </div>
  );
}

function Strip({
  title,
  controls,
  isLoading,
  isError,
  children,
  more,
}: {
  readonly title: string;
  readonly controls?: ReactNode;
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly children: ReactNode;
  /** Detail that stays folded until asked for. */
  readonly more?: { label: string; content: ReactNode };
}) {
  const [open, setOpen] = useState(false);
  const canSeeAnalytics = useCan("analytics");
  return (
    <section className={`${ADMIN_STYLE.card} px-4 py-3`} aria-label={title}>
      <header className="mb-2.5 flex flex-wrap items-center gap-2">
        <h2 className="text-[12.5px] font-semibold uppercase tracking-[0.04em] text-[#687182]">{title}</h2>
        <div className="ml-auto flex items-center gap-3">
          {canSeeAnalytics && (
            <Link href="/admin/analytics" className="text-[12px] font-semibold text-[#385da8] hover:underline">
              All analytics
            </Link>
          )}
          {controls}
        </div>
      </header>
      {isLoading ? (
        <div className="h-[52px] animate-pulse rounded-lg bg-[#f6f7f9]" />
      ) : isError ? (
        <p className="py-3 text-[12.5px] text-[#8a92a3]">These figures could not be loaded. The list below is unaffected.</p>
      ) : (
        <>
          {children}
          {more && (
            <div className="mt-3 border-t border-[#f0f2f5] pt-2">
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#385da8]"
              >
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
                {more.label}
              </button>
              {open && <div className="mt-3">{more.content}</div>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** "48 (+12%)" against the week before. */
function withChange(now: number, before: number): string {
  if (!before) return formatCount(now);
  const text = formatChange((now - before) / before);
  return text && now !== before ? `${formatCount(now)} (${text})` : formatCount(now);
}

/* ------------------------------------------------------------------------ */
/* Home: the pulse                                                          */
/* ------------------------------------------------------------------------ */

export function PulseStrip() {
  const can = useCan("dashboard");
  const { data, isLoading, isError } = useGetPulseStripQuery(undefined, { skip: !can, pollingInterval: 60_000 });
  if (!can) return null;
  const items = data
    ? [
        { label: "Sign-ups, 7 days", value: withChange(data.signups_7_days, data.signups_previous_7_days) },
        { label: "Applications, 7 days", value: withChange(data.applications_7_days, data.applications_previous_7_days) },
        { label: "Hires, 7 days", value: withChange(data.hires_7_days, data.hires_previous_7_days) },
        ...(data.revenue_today_minor !== null
          ? [
              { label: "Received today", value: formatMoney(data.revenue_today_minor, { compact: true }), hint: `${formatCount(data.payments_today)} payments` },
              {
                label: "Failed payments today",
                value: formatCount(data.failed_payments_today),
                tone: (data.failed_payments_today ?? 0) > 0 ? ("warn" as const) : ("default" as const),
              },
            ]
          : []),
        {
          label: "Background work waiting",
          value: formatCount(data.outbox_pending),
          hint: data.outbox_oldest_minutes === null ? "nothing stuck" : `oldest ${formatMinutes(data.outbox_oldest_minutes)}`,
          tone: (data.outbox_oldest_minutes ?? 0) > 10 ? ("warn" as const) : ("default" as const),
        },
      ]
    : [];
  return (
    <Strip title="This week" isLoading={isLoading} isError={isError}>
      <StatRow items={items} />
    </Strip>
  );
}

/* ------------------------------------------------------------------------ */
/* Approvals & flags                                                        */
/* ------------------------------------------------------------------------ */

export function KybStrip() {
  const can = useCan("kyb");
  const [days, setDays, range] = useStripRange();
  const { data, isLoading, isError } = useGetKybStripQuery(range, { skip: !can });
  if (!can) return null;
  return (
    <Strip title="Employer approvals" controls={<DayPills days={days} onChange={setDays} />} isLoading={isLoading} isError={isError}>
      {data && (
        <StatRow
          items={[
            { label: "Submitted", value: formatCount(data.submitted), hint: `${formatCount(data.resubmitted)} resubmissions` },
            { label: "Decided", value: formatCount(data.decided), hint: `${formatCount(data.auto_approved)} automatic` },
            { label: "Approval rate", value: formatRate(data.approval_rate) },
            { label: "Sent back", value: formatCount(data.sent_back) },
            { label: "Rejected", value: formatCount(data.rejected) },
            {
              label: "Time to decision",
              value: formatHours(data.median_hours_to_decision),
              hint: "median",
              tone: (data.median_hours_to_decision ?? 0) > 48 ? "warn" : "default",
            },
          ]}
        />
      )}
    </Strip>
  );
}

export function IntegrityStrip() {
  const can = useCan("integrity");
  const [days, setDays, range] = useStripRange();
  const { data, isLoading, isError } = useGetIntegrityStripQuery(range, { skip: !can });
  if (!can) return null;
  const sev = data?.by_severity ?? {};
  return (
    <Strip
      title="Flags"
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      more={
        data && data.rules.length > 0
          ? {
              label: "By rule",
              content: (
                <>
                  <p className="mb-2 text-[12px] text-[#687182]">
                    A rule whose flags are mostly cleared is flagging people who did nothing wrong.
                  </p>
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
                  />
                </>
              ),
            }
          : undefined
      }
    >
      {data && (
        <StatRow
          items={[
            { label: "Raised", value: formatCount(data.raised) },
            { label: "High", value: formatCount(sev.HIGH ?? 0), tone: (sev.HIGH ?? 0) > 0 ? "warn" : "default" },
            { label: "Medium / low", value: `${formatCount(sev.MEDIUM ?? 0)} / ${formatCount(sev.LOW ?? 0)}` },
            { label: "Resolved", value: formatCount(data.resolved) },
            { label: "Time to resolve", value: formatHours(data.median_hours_to_resolve), hint: "median" },
            {
              label: "Hidden from employers now",
              value: formatCount(data.held_back_now),
              tone: data.held_back_now > 0 ? "warn" : "default",
            },
          ]}
        />
      )}
    </Strip>
  );
}

/* ------------------------------------------------------------------------ */
/* Disputes and help requests                                               */
/* ------------------------------------------------------------------------ */

export function DisputeStrip() {
  const can = useCan("disputes");
  const [days, setDays, range] = useStripRange();
  const { data, isLoading, isError } = useGetDisputeStripQuery(range, { skip: !can });
  if (!can) return null;
  return (
    <Strip
      title="Disputes"
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      more={
        data && data.by_kind.length > 0
          ? {
              label: "By kind",
              content: (
                <BarList
                  items={data.by_kind.map((k) => ({ key: k.key, label: labelFor(k.key), value: k.count }))}
                  format={formatCount}
                />
              ),
            }
          : undefined
      }
    >
      {data && (
        <StatRow
          items={[
            { label: "Opened", value: formatCount(data.opened) },
            { label: "Closed", value: formatCount(data.closed) },
            { label: "Time to close", value: formatHours(data.median_hours_to_close), hint: "median" },
            {
              label: "Unassigned over 48 h",
              value: formatCount(data.unassigned_over_48_hours),
              tone: data.unassigned_over_48_hours > 0 ? "warn" : "default",
            },
            { label: "Hire disputes", value: formatCount(data.hire_disputes), hint: `${formatCount(data.hires)} hires in range` },
            {
              label: "Per 100 hires",
              value: data.disputes_per_100_hires === null ? "—" : data.disputes_per_100_hires.toFixed(1),
            },
          ]}
        />
      )}
    </Strip>
  );
}

export function SupportStrip() {
  const can = useCan("support");
  const [days, setDays, range] = useStripRange();
  const { data, isLoading, isError } = useGetSupportStripQuery(range, { skip: !can });
  if (!can) return null;
  return (
    <Strip
      title="Help requests"
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      more={
        data && data.by_topic.length > 0
          ? {
              label: "What people ask about",
              content: (
                <BarList
                  items={data.by_topic.map((k) => ({ key: k.key, label: labelFor(k.key), value: k.count }))}
                  format={formatCount}
                />
              ),
            }
          : undefined
      }
    >
      {data && (
        <StatRow
          items={[
            { label: "Opened", value: formatCount(data.opened) },
            { label: "Open now", value: formatCount(data.open_now), tone: data.open_now > 0 ? "warn" : "default" },
            { label: "First reply", value: formatMinutes(data.median_minutes_to_first_reply), hint: "median" },
            { label: "Time to close", value: formatHours(data.median_hours_to_close), hint: "median" },
            { label: "Reopened", value: formatCount(data.reopened) },
            {
              label: "Per 1,000 active",
              value: data.per_1000_active === null ? "—" : data.per_1000_active.toFixed(1),
              hint: "candidates",
            },
          ]}
        />
      )}
    </Strip>
  );
}

/* ------------------------------------------------------------------------ */
/* People, companies and colleges                                           */
/* ------------------------------------------------------------------------ */

export function CandidatesStrip() {
  const can = useCan("candidate_drilldown");
  const { data, isLoading, isError } = useGetCandidatesStripQuery(undefined, { skip: !can });
  if (!can) return null;
  return (
    <Strip title="Candidates now" isLoading={isLoading} isError={isError}>
      {data && (
        <StatRow
          items={[
            { label: "Active accounts", value: formatCount(data.active) },
            { label: "Signed up, 7 days", value: formatCount(data.signed_up_7_days) },
            { label: "Scored", value: formatCount(data.scored), hint: formatRate(data.active ? data.scored / data.active : null) },
            { label: "With access", value: formatCount(data.with_access), hint: "paid or college seat" },
            {
              label: "Hidden by a flag",
              value: formatCount(data.held_back),
              tone: data.held_back > 0 ? "warn" : "default",
            },
          ]}
        />
      )}
    </Strip>
  );
}

export function LeadsStrip() {
  const can = useCan("sales_leads");
  const [days, setDays, range] = useStripRange(90);
  const { data, isLoading, isError } = useGetLeadsStripQuery(range, { skip: !can });
  if (!can) return null;
  const totals = data?.cohorts.reduce(
    (t, c) => ({ signed_up: t.signed_up + c.signed_up, profile: t.profile + c.profile_complete, cv: t.cv + c.resume_downloaded, paid: t.paid + c.paid }),
    { signed_up: 0, profile: 0, cv: 0, paid: 0 },
  );
  return (
    <Strip
      title="Sign-ups to paid"
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      more={
        data && data.cohorts.length > 0
          ? {
              label: "Week by week",
              content: (
                <FigureTable
                  columns={[
                    { key: "week", label: "Signed up in week of" },
                    { key: "signed", label: "Signed up", align: "right" },
                    { key: "profile", label: "Profile done", align: "right" },
                    { key: "cv", label: "Downloaded CV", align: "right" },
                    { key: "seat", label: "College seat", align: "right" },
                    { key: "paid", label: "Paid", align: "right" },
                    { key: "rate", label: "Paid share", align: "right" },
                  ]}
                  rows={data.cohorts.map((c) => ({
                    week: formatDay(c.week_start),
                    signed: formatCount(c.signed_up),
                    profile: formatCount(c.profile_complete),
                    cv: formatCount(c.resume_downloaded),
                    seat: formatCount(c.college_seat),
                    paid: formatCount(c.paid),
                    rate: formatRate(c.signed_up ? c.paid / c.signed_up : null),
                  }))}
                />
              ),
            }
          : undefined
      }
    >
      {data && totals && (
        <StatRow
          items={[
            { label: "Signed up", value: formatCount(totals.signed_up) },
            { label: "Finished profile", value: formatCount(totals.profile), hint: formatRate(totals.signed_up ? totals.profile / totals.signed_up : null) },
            { label: "Downloaded a CV", value: formatCount(totals.cv) },
            { label: "Paid", value: formatCount(totals.paid) },
            { label: "Sign-up to paid", value: formatRate(data.conversion) },
          ]}
        />
      )}
    </Strip>
  );
}

export function OrganisationsStrip({ segment }: { readonly segment: "employers" | "institutions" }) {
  const can = useCan("tenants");
  const { data, isLoading, isError } = useGetOrganisationsStripQuery(undefined, { skip: !can });
  if (!can) return null;
  const items = !data
    ? []
    : segment === "employers"
      ? [
          { label: "Paying employers", value: formatCount(data.paying_employers) },
          { label: "With a live job", value: formatCount(data.employers_with_live_job) },
          {
            label: "Paying, no live job",
            value: formatCount(data.quiet_paying_employers),
            hint: "at risk of not renewing",
            tone: data.quiet_paying_employers > 0 ? ("warn" as const) : ("default" as const),
          },
          { label: "Renewals due, 30 days", value: formatCount(data.renewals_due_30_days) },
        ]
      : [
          { label: "Paying colleges", value: formatCount(data.paying_colleges) },
          { label: "Seats given", value: formatCount(data.seats_allocated) },
          { label: "Seats in use", value: formatCount(data.seats_used) },
          { label: "Seat use", value: formatRate(data.seats_allocated ? data.seats_used / data.seats_allocated : null) },
        ];
  return (
    <Strip title={segment === "employers" ? "Employers now" : "Institutions now"} isLoading={isLoading} isError={isError}>
      <StatRow items={items} />
    </Strip>
  );
}

/* ------------------------------------------------------------------------ */
/* Courses and discount codes                                               */
/* ------------------------------------------------------------------------ */

export function CoursesStrip() {
  const can = useCan("courses");
  const [days, setDays, range] = useStripRange(90);
  const { data, isLoading, isError } = useGetCoursesStripQuery(range, { skip: !can });
  if (!can) return null;
  const courses = data?.courses ?? [];
  const sum = (pick: (c: (typeof courses)[number]) => number) => courses.reduce((t, c) => t + pick(c), 0);
  const bought = sum((c) => c.purchases);
  const finished = sum((c) => c.completions);
  return (
    <Strip
      title="Courses"
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      more={
        courses.some((c) => c.purchases > 0 || c.learners_started > 0)
          ? {
              label: "Where learners stop",
              content: (
                <div className="flex flex-col gap-5">
                  {courses.filter((c) => c.purchases > 0 || c.learners_started > 0).map((c) => (
                    <div key={c.code}>
                      <p className="mb-2 text-[13px] font-semibold text-[#172033]">
                        {c.title}
                        <span className="ml-2 font-normal text-[#687182]">
                          {formatCount(c.learners_started)} started · {formatCount(c.completions)} finished
                        </span>
                      </p>
                      <BarList
                        items={c.lessons.map((l) => ({
                          key: l.lesson_id,
                          label: `${l.module_title} · ${l.title}`,
                          value: l.started,
                          detail: `${formatCount(l.completed)} watched to the end`,
                        }))}
                        format={(v) => `${formatCount(v)} opened`}
                        max={Math.max(c.learners_started, 1)}
                        empty="No lessons published"
                      />
                    </div>
                  ))}
                </div>
              ),
            }
          : undefined
      }
    >
      <StatRow
        items={[
          { label: "Bought", value: formatCount(bought) },
          { label: "Started a lesson", value: formatCount(sum((c) => c.learners_started)) },
          { label: "Finished", value: formatCount(finished) },
          { label: "Finish rate", value: formatRate(bought ? finished / bought : null) },
          { label: "Revenue", value: formatMoney(sum((c) => c.revenue_minor), { compact: true }) },
        ]}
      />
    </Strip>
  );
}

export function DiscountsStrip() {
  const can = useCan("discounts_read");
  const [days, setDays, range] = useStripRange();
  const { data, isLoading, isError } = useGetDiscountsStripQuery(range, { skip: !can });
  if (!can) return null;
  return (
    <Strip
      title="Codes used"
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      more={
        data && data.top_codes.length > 0
          ? {
              label: "Most used codes",
              content: (
                <BarList
                  items={data.top_codes.map((k) => ({
                    key: k.key,
                    label: k.key,
                    value: k.count,
                    detail: k.amount_minor ? `${formatMoney(k.amount_minor, { compact: true })} off` : undefined,
                  }))}
                  format={(v) => `${formatCount(v)} uses`}
                />
              ),
            }
          : undefined
      }
    >
      {data && (
        <StatRow
          items={[
            { label: "Uses", value: formatCount(data.redemptions) },
            { label: "Given off", value: formatMoney(data.discount_minor, { compact: true }) },
            { label: "Paid with a code", value: formatMoney(data.net_revenue_minor, { compact: true }), hint: `list ${formatMoney(data.list_revenue_minor, { compact: true })}` },
            { label: "Renewed, first paid with a code", value: formatRate(data.repeat_rate_with_code) },
            { label: "Renewed, first paid without", value: formatRate(data.repeat_rate_without_code) },
          ]}
        />
      )}
    </Strip>
  );
}
