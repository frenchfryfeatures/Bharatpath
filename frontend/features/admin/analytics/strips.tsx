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
import { CalendarDays } from "lucide-react";

import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import {
  type AnalyticsRange,
  type CandidatesStrip as CandidatesStripData,
  type CoursesStrip as CoursesStripData,
  type DiscountsStrip as DiscountsStripData,
  type DisputeStrip as DisputeStripData,
  type IntegrityStrip as IntegrityStripData,
  type KybStrip as KybStripData,
  type LeadsStrip as LeadsStripData,
  type OrganisationsStrip as OrganisationsStripData,
  type SupportStrip as SupportStripData,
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

import { CARD, MetaPill, PrimaryLink } from "./ui";
import { type StatItem, StatRow } from "./charts";
import {
  formatChange,
  formatCount,
  formatHours,
  formatMinutes,
  formatMoney,
  formatRate,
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

export function useCan(capability: StripCapability): boolean {
  const { user } = useSessionIdentity();
  const role = user?.backendRole;
  return Boolean(
    role && (STRIP_ROLES[capability] as readonly string[]).includes(role),
  );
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
function useStripRange(
  initial: StripDays = 30,
): [StripDays, (d: StripDays) => void, AnalyticsRange] {
  const [days, setDays] = useState<StripDays>(initial);
  const range = useMemo(() => {
    const today = istToday();
    return { start: minusDays(today, days - 1), end: today };
  }, [days]);
  return [days, setDays, range];
}

function DayPills({
  days,
  onChange,
}: {
  readonly days: StripDays;
  readonly onChange: (d: StripDays) => void;
}) {
  return (
    <div
      className="inline-flex rounded-full bg-[#f2f2f4] p-0.5"
      role="group"
      aria-label="Period"
    >
      {STRIP_DAYS.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          aria-pressed={days === n}
          className={`rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#18181b] ${
            days === n
              ? "bg-white text-[#18181b] shadow-[0_1px_2px_rgba(24,24,27,0.08)] ring-1 ring-[#e7e7ea]"
              : "text-[#71717a] hover:text-[#18181b]"
          }`}
        >
          {n}d
        </button>
      ))}
    </div>
  );
}

/** Where a strip's "View details" goes, with the strip's own range carried over. */
function detailsHref(
  path: string,
  days?: StripDays,
  extra: Record<string, string> = {},
): string {
  const query = new URLSearchParams({
    ...extra,
    ...(days ? { period: String(days) } : {}),
  });
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

function Strip({
  title,
  caption,
  controls,
  isLoading,
  isError,
  children,
  details,
}: {
  readonly title: string;
  /** What the figures cover, in a few words ("Last 30 days", "Right now"). */
  readonly caption: string;
  readonly controls?: ReactNode;
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly children: ReactNode;
  /** The drill-down page, when this role may open it. */
  readonly details?: { href: string; label?: string };
}) {
  return (
    <section className={`${CARD} flex flex-col gap-4 p-5`} aria-label={title}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h2 className="text-[17px] font-medium leading-6 tracking-[-0.01em] text-[#18181b]">
            {title}
          </h2>
          <MetaPill icon={CalendarDays} value={caption} bordered />
        </div>
        <div className="ml-auto flex items-center gap-2">
          {controls}
          {details && (
            <PrimaryLink href={details.href}>
              {details.label ?? "View details"}
            </PrimaryLink>
          )}
        </div>
      </header>
      {isLoading ? (
        <div className="h-[74px] animate-pulse rounded-xl bg-[#f4f4f5]" />
      ) : isError ? (
        <p className="rounded-xl border border-[#ededf0] bg-[#fafafa] px-4 py-4 text-[13px] text-[#71717a]">
          These figures could not be loaded. The list below is unaffected.
        </p>
      ) : (
        children
      )}
    </section>
  );
}

function rangeCaption(days: StripDays): string {
  return `Last ${days} days`;
}

/** A count, and its change against the week before as the line beneath. */
function withChange(label: string, now: number, before: number): StatItem {
  const text = before ? formatChange((now - before) / before) : null;
  return {
    label,
    value: formatCount(now),
    hint:
      text && now !== before
        ? `${text} on the 7 days before`
        : before
          ? "Same as the 7 days before"
          : "None the 7 days before",
  };
}

/* ------------------------------------------------------------------------ */
/* Home: the pulse                                                          */
/* ------------------------------------------------------------------------ */

export function PulseStrip() {
  const can = useCan("dashboard");
  const canAnalytics = useCan("analytics");
  const { data, isLoading, isError } = useGetPulseStripQuery(undefined, {
    skip: !can,
    pollingInterval: 60_000,
  });
  if (!can) return null;
  const items = data
    ? [
        withChange(
          "Sign-ups",
          data.signups_7_days,
          data.signups_previous_7_days,
        ),
        withChange(
          "Applications",
          data.applications_7_days,
          data.applications_previous_7_days,
        ),
        withChange("Hires", data.hires_7_days, data.hires_previous_7_days),
        ...(data.revenue_today_minor !== null
          ? [
              {
                label: "Received today",
                value: formatMoney(data.revenue_today_minor, { compact: true }),
                hint: `${formatCount(data.payments_today)} payments`,
              },
              {
                label: "Failed payments today",
                value: formatCount(data.failed_payments_today),
                tone:
                  (data.failed_payments_today ?? 0) > 0
                    ? ("warn" as const)
                    : ("default" as const),
              },
            ]
          : []),
        {
          label: "Background work waiting",
          value: formatCount(data.outbox_pending),
          hint:
            data.outbox_oldest_minutes === null
              ? "Nothing stuck"
              : `Oldest ${formatMinutes(data.outbox_oldest_minutes)}`,
          tone:
            (data.outbox_oldest_minutes ?? 0) > 10
              ? ("warn" as const)
              : ("default" as const),
        },
      ]
    : [];
  return (
    <Strip
      title="This week"
      caption="Last 7 days, against the 7 before"
      isLoading={isLoading}
      isError={isError}
      details={
        canAnalytics
          ? { href: "/admin/analytics", label: "Open analytics" }
          : undefined
      }
    >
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
  const { data, isLoading, isError } = useGetKybStripQuery(range, {
    skip: !can,
  });
  if (!can) return null;
  return (
    <Strip
      title="Employer approvals"
      caption={rangeCaption(days)}
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      details={{
        href: detailsHref("/admin/queue/analytics", days, { tab: "kyb" }),
      }}
    >
      {data && <StatRow items={kybItems(data)} />}
    </Strip>
  );
}

export function kybItems(data: KybStripData): StatItem[] {
  return [
    {
      label: "Submitted",
      value: formatCount(data.submitted),
      hint: `${formatCount(data.resubmitted)} resubmitted`,
    },
    {
      label: "Decided",
      value: formatCount(data.decided),
      hint: `${formatCount(data.auto_approved)} automatic`,
    },
    {
      label: "Approval rate",
      value: formatRate(data.approval_rate),
      hint: "of approved and rejected",
    },
    { label: "Sent back", value: formatCount(data.sent_back) },
    { label: "Rejected", value: formatCount(data.rejected) },
    {
      label: "Time to decision",
      value: formatHours(data.median_hours_to_decision),
      hint: "Median",
      tone: (data.median_hours_to_decision ?? 0) > 48 ? "warn" : "default",
    },
  ];
}

export function IntegrityStrip() {
  const can = useCan("integrity");
  const [days, setDays, range] = useStripRange();
  const { data, isLoading, isError } = useGetIntegrityStripQuery(range, {
    skip: !can,
  });
  if (!can) return null;
  return (
    <Strip
      title="Flags"
      caption={rangeCaption(days)}
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      details={{
        href: detailsHref("/admin/queue/analytics", days, { tab: "integrity" }),
      }}
    >
      {data && <StatRow items={integrityItems(data)} />}
    </Strip>
  );
}

export function integrityItems(data: IntegrityStripData): StatItem[] {
  const sev = data.by_severity;
  return [
    { label: "Raised", value: formatCount(data.raised) },
    {
      label: "High",
      value: formatCount(sev.HIGH ?? 0),
      tone: (sev.HIGH ?? 0) > 0 ? "warn" : "default",
    },
    {
      label: "Medium and low",
      value: formatCount((sev.MEDIUM ?? 0) + (sev.LOW ?? 0)),
    },
    { label: "Resolved", value: formatCount(data.resolved) },
    {
      label: "Time to resolve",
      value: formatHours(data.median_hours_to_resolve),
      hint: "Median",
    },
    {
      label: "Hidden from employers",
      value: formatCount(data.held_back_now),
      hint: "Right now",
      tone: data.held_back_now > 0 ? "warn" : "default",
    },
  ];
}

/* ------------------------------------------------------------------------ */
/* Disputes and help requests                                               */
/* ------------------------------------------------------------------------ */

export function DisputeStrip() {
  const can = useCan("disputes");
  const [days, setDays, range] = useStripRange();
  const { data, isLoading, isError } = useGetDisputeStripQuery(range, {
    skip: !can,
  });
  if (!can) return null;
  return (
    <Strip
      title="Disputes"
      caption={rangeCaption(days)}
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      details={{ href: detailsHref("/admin/disputes/analytics", days) }}
    >
      {data && <StatRow items={disputeItems(data)} />}
    </Strip>
  );
}

export function disputeItems(data: DisputeStripData): StatItem[] {
  return [
    { label: "Opened", value: formatCount(data.opened) },
    { label: "Closed", value: formatCount(data.closed) },
    {
      label: "Time to close",
      value: formatHours(data.median_hours_to_close),
      hint: "Median",
    },
    {
      label: "Unassigned over 48 h",
      value: formatCount(data.unassigned_over_48_hours),
      hint: "Right now",
      tone: data.unassigned_over_48_hours > 0 ? "warn" : "default",
    },
    {
      label: "Hire disputes",
      value: formatCount(data.hire_disputes),
      hint: `${formatCount(data.hires)} hires`,
    },
    {
      label: "Per 100 hires",
      value:
        data.disputes_per_100_hires === null
          ? "—"
          : data.disputes_per_100_hires.toFixed(1),
    },
  ];
}

export function SupportStrip() {
  const can = useCan("support");
  const [days, setDays, range] = useStripRange();
  const { data, isLoading, isError } = useGetSupportStripQuery(range, {
    skip: !can,
  });
  if (!can) return null;
  return (
    <Strip
      title="Help requests"
      caption={rangeCaption(days)}
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      details={{ href: detailsHref("/admin/support/analytics", days) }}
    >
      {data && <StatRow items={supportItems(data)} />}
    </Strip>
  );
}

export function supportItems(data: SupportStripData): StatItem[] {
  return [
    { label: "Opened", value: formatCount(data.opened) },
    {
      label: "Open now",
      value: formatCount(data.open_now),
      tone: data.open_now > 0 ? "warn" : "default",
    },
    {
      label: "First reply",
      value: formatMinutes(data.median_minutes_to_first_reply),
      hint: "Median",
    },
    {
      label: "Time to close",
      value: formatHours(data.median_hours_to_close),
      hint: "Median",
    },
    { label: "Reopened", value: formatCount(data.reopened) },
    {
      label: "Per 1,000 active",
      value:
        data.per_1000_active === null ? "—" : data.per_1000_active.toFixed(1),
      hint: "Candidates",
    },
  ];
}

/* ------------------------------------------------------------------------ */
/* People, companies and colleges                                           */
/* ------------------------------------------------------------------------ */

export function CandidatesStrip() {
  const can = useCan("candidate_drilldown");
  const canAnalytics = useCan("analytics");
  const { data, isLoading, isError } = useGetCandidatesStripQuery(undefined, {
    skip: !can,
  });
  if (!can) return null;
  return (
    <Strip
      title="Candidates"
      caption="Right now"
      isLoading={isLoading}
      isError={isError}
      details={
        canAnalytics
          ? {
              href: detailsHref("/admin/users/analytics", undefined, {
                view: "candidates",
              }),
            }
          : undefined
      }
    >
      {data && <StatRow items={candidateItems(data)} />}
    </Strip>
  );
}

export function candidateItems(data: CandidatesStripData): StatItem[] {
  return [
    { label: "Active accounts", value: formatCount(data.active) },
    { label: "Signed up, 7 days", value: formatCount(data.signed_up_7_days) },
    {
      label: "Scored",
      value: formatCount(data.scored),
      hint: formatRate(data.active ? data.scored / data.active : null),
    },
    {
      label: "With access",
      value: formatCount(data.with_access),
      hint: "Paid or college seat",
    },
    {
      label: "Hidden by a flag",
      value: formatCount(data.held_back),
      tone: data.held_back > 0 ? "warn" : "default",
    },
  ];
}

export function leadTotals(data: LeadsStripData) {
  return data.cohorts.reduce(
    (t, c) => ({
      signed_up: t.signed_up + c.signed_up,
      profile: t.profile + c.profile_complete,
      cv: t.cv + c.resume_downloaded,
      seat: t.seat + c.college_seat,
      paid: t.paid + c.paid,
    }),
    { signed_up: 0, profile: 0, cv: 0, seat: 0, paid: 0 },
  );
}

export function leadItems(data: LeadsStripData): StatItem[] {
  const totals = leadTotals(data);
  return [
    { label: "Signed up", value: formatCount(totals.signed_up) },
    {
      label: "Finished profile",
      value: formatCount(totals.profile),
      hint: formatRate(
        totals.signed_up ? totals.profile / totals.signed_up : null,
      ),
    },
    { label: "Downloaded a CV", value: formatCount(totals.cv) },
    {
      label: "Paid",
      value: formatCount(totals.paid),
      hint: `${formatCount(totals.seat)} college seats`,
    },
    { label: "Sign-up to paid", value: formatRate(data.conversion) },
  ];
}

export function LeadsStrip() {
  const can = useCan("sales_leads");
  const canAnalytics = useCan("analytics");
  const [days, setDays, range] = useStripRange(90);
  const { data, isLoading, isError } = useGetLeadsStripQuery(range, {
    skip: !can,
  });
  if (!can) return null;
  return (
    <Strip
      title="Sign-ups to paid"
      caption={`Candidates who signed up in the last ${days} days`}
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      details={
        canAnalytics
          ? {
              href: detailsHref("/admin/users/analytics", days, {
                view: "leads",
              }),
            }
          : undefined
      }
    >
      {data && <StatRow items={leadItems(data)} />}
    </Strip>
  );
}

export function organisationItems(
  data: OrganisationsStripData,
  segment: "employers" | "institutions",
): StatItem[] {
  return segment === "employers"
    ? [
        {
          label: "Paying employers",
          value: formatCount(data.paying_employers),
        },
        {
          label: "With a live job",
          value: formatCount(data.employers_with_live_job),
        },
        {
          label: "Paying, no live job",
          value: formatCount(data.quiet_paying_employers),
          hint: "Likely not to renew",
          tone: data.quiet_paying_employers > 0 ? "warn" : "default",
        },
        {
          label: "Renewals due, 30 days",
          value: formatCount(data.renewals_due_30_days),
        },
      ]
    : [
        { label: "Paying colleges", value: formatCount(data.paying_colleges) },
        { label: "Seats given", value: formatCount(data.seats_allocated) },
        { label: "Seats in use", value: formatCount(data.seats_used) },
        {
          label: "Seat use",
          value: formatRate(
            data.seats_allocated
              ? data.seats_used / data.seats_allocated
              : null,
          ),
        },
      ];
}

export function OrganisationsStrip({
  segment,
}: {
  readonly segment: "employers" | "institutions";
}) {
  const can = useCan("tenants");
  const canAnalytics = useCan("analytics");
  const { data, isLoading, isError } = useGetOrganisationsStripQuery(
    undefined,
    { skip: !can },
  );
  if (!can) return null;
  return (
    <Strip
      title={segment === "employers" ? "Employers" : "Institutions"}
      caption="Right now"
      isLoading={isLoading}
      isError={isError}
      details={
        canAnalytics
          ? {
              href: detailsHref("/admin/organisations/analytics", undefined, {
                segment,
              }),
            }
          : undefined
      }
    >
      {data && <StatRow items={organisationItems(data, segment)} />}
    </Strip>
  );
}

/* ------------------------------------------------------------------------ */
/* Courses and discount codes                                               */
/* ------------------------------------------------------------------------ */

export function courseTotals(data: CoursesStripData) {
  const sum = (pick: (c: CoursesStripData["courses"][number]) => number) =>
    data.courses.reduce((t, c) => t + pick(c), 0);
  return {
    bought: sum((c) => c.purchases),
    started: sum((c) => c.learners_started),
    finished: sum((c) => c.completions),
    revenue: sum((c) => c.revenue_minor),
  };
}

export function courseItems(data: CoursesStripData): StatItem[] {
  const t = courseTotals(data);
  return [
    { label: "Bought", value: formatCount(t.bought) },
    { label: "Started a lesson", value: formatCount(t.started) },
    { label: "Finished", value: formatCount(t.finished) },
    {
      label: "Finish rate",
      value: formatRate(t.bought ? t.finished / t.bought : null),
      hint: "Of those who bought",
    },
    { label: "Revenue", value: formatMoney(t.revenue, { compact: true }) },
  ];
}

export function CoursesStrip() {
  const can = useCan("courses");
  const [days, setDays, range] = useStripRange(90);
  const { data, isLoading, isError } = useGetCoursesStripQuery(range, {
    skip: !can,
  });
  if (!can) return null;
  return (
    <Strip
      title="Courses"
      caption={rangeCaption(days)}
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      details={{ href: detailsHref("/admin/courses/analytics", days) }}
    >
      {data && <StatRow items={courseItems(data)} />}
    </Strip>
  );
}

export function discountItems(data: DiscountsStripData): StatItem[] {
  return [
    { label: "Uses", value: formatCount(data.redemptions) },
    {
      label: "Given off",
      value: formatMoney(data.discount_minor, { compact: true }),
    },
    {
      label: "Paid with a code",
      value: formatMoney(data.net_revenue_minor, { compact: true }),
      hint: `List price ${formatMoney(data.list_revenue_minor, { compact: true })}`,
    },
    {
      label: "Renewed, used a code",
      value: formatRate(data.repeat_rate_with_code),
      hint: "First payment had a code",
    },
    {
      label: "Renewed, no code",
      value: formatRate(data.repeat_rate_without_code),
      hint: "First payment had none",
    },
  ];
}

export function DiscountsStrip() {
  const can = useCan("discounts_read");
  const [days, setDays, range] = useStripRange();
  const { data, isLoading, isError } = useGetDiscountsStripQuery(range, {
    skip: !can,
  });
  if (!can) return null;
  return (
    <Strip
      title="Codes used"
      caption={rangeCaption(days)}
      controls={<DayPills days={days} onChange={setDays} />}
      isLoading={isLoading}
      isError={isError}
      details={{ href: detailsHref("/admin/discount-codes/analytics", days) }}
    >
      {data && <StatRow items={discountItems(data)} />}
    </Strip>
  );
}
