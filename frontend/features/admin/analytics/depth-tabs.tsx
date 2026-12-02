"use client";

/**
 * The People and Employers tabs of the Analytics page (2026-12-01): who the
 * candidates and the employers are, how far they get, what candidates want
 * and what employers post. Backend: `admin/analytics_depth_*.py`.
 *
 * Counts and shares only. Free text (skills, courses, cities, roles) under
 * ten people arrives as one "Other" row; a median over fewer than ten values
 * arrives as null and is shown as "—". No gender, no age, no score: bands
 * are drawn as stacked bars, never a gauge. Employers are organisations and
 * the table names them, as every console list does.
 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

import { SearchInput } from "@/components/ui/search-input";
import {
  type BandSplit,
  type Breakdown,
  type EmployerSegment,
  type EmployersAnalytics,
  type EmployerTableRow,
  type EmployerTableSort,
  type Kpi,
  type PeopleAnalytics,
  type PeopleSegment,
  type RetentionCohort,
  type SupplyDemandRow,
  useGetAnalyticsEmployersQuery,
  useGetAnalyticsEmployerTableQuery,
  useGetAnalyticsPeopleQuery,
} from "@/store/api/admin-analytics-api";

import { INDIAN_STATES } from "@/features/student/onboarding/constants";

import {
  BarList,
  ChartCard,
  EmptyChart,
  FigureTable,
  Funnel,
  KpiTile,
  StatRow,
} from "./charts";
import { downloadCsv } from "./csv";
import { CARD } from "./ui";
import {
  formatAverage,
  formatCount,
  formatDay,
  formatHours,
  formatMoney,
  formatRate,
  labelFor,
} from "./format";
import { ExportButton, Failed, Grid, kpiValue, Loading } from "./parts";
import type { RangeState } from "./range";

/* ------------------------------------------------------------------------ */
/* Shared                                                                   */
/* ------------------------------------------------------------------------ */

const NOT_GIVEN_KEYS = new Set(["NOT_GIVEN", "PERIOD_NOT_GIVEN"]);

function label(key: string): string {
  if (key === "OTHER") return "Other (each under 10)";
  return labelFor(key);
}

function SectionTitle({
  children,
  note,
}: {
  readonly children: ReactNode;
  readonly note?: string;
}) {
  return (
    <h2 className="mt-4 max-w-[760px] text-[20px] font-medium leading-[1.3] tracking-[-0.015em] text-[#18181b]">
      {children}.
      {note && (
        <span className="text-[#71717a]">
          {" "}
          {note.charAt(0).toUpperCase() + note.slice(1)}.
        </span>
      )}
    </h2>
  );
}

/**
 * A breakdown as bars, each with its share of those who answered. "Not
 * given" is left off the bars (it would dwarf every answer while profiles
 * are mostly empty); the card's subtitle says how many answered.
 */
function Bars({
  items,
  free = false,
  hideNotGiven = true,
}: {
  readonly items: readonly Breakdown[];
  /** Free text: say how many were folded. */
  readonly free?: boolean;
  readonly hideNotGiven?: boolean;
}) {
  const total = items.reduce((sum, i) => sum + i.count, 0);
  const shown = hideNotGiven
    ? items.filter((i) => !NOT_GIVEN_KEYS.has(i.key))
    : items;
  const answered = shown.reduce((sum, i) => sum + i.count, 0);
  const base = hideNotGiven ? answered : total;
  return (
    <div className="flex flex-col gap-2">
      <BarList
        items={shown.map((i) => ({
          key: i.key,
          label: label(i.key),
          value: i.count,
          detail: base ? formatRate(i.count / base) : undefined,
        }))}
        format={formatCount}
        empty={
          free ? "No value shared by 10 or more yet" : "Nothing recorded yet"
        }
      />
      {answered < total && (
        <p className="text-[11px] text-[#a1a1aa]">
          {formatCount(answered)} of {formatCount(total)} answered · shares are
          of those who answered
        </p>
      )}
    </div>
  );
}

/**
 * Bands are ordinal, so one hue, light to dark. They arrive lowest first
 * (ENTRY ... STRONG), so the last, best band is the darkest.
 */
const BAND_SHADES = ["#c9def6", "#7fb0ea", "#2a78d6", "#1c4f8f"];

function bandShade(index: number, count: number): string {
  const fromBest = count - 1 - index;
  return BAND_SHADES[Math.max(0, BAND_SHADES.length - 1 - fromBest)];
}

/** Each segment's scored candidates across the bands, as a 100% bar. */
function BandSplits({
  splits,
  order,
}: {
  readonly splits: readonly BandSplit[];
  /** Band keys, lowest first, as the overall split lists them. */
  readonly order: readonly string[];
}) {
  if (splits.length === 0) {
    return <EmptyChart text="No group has 10 or more scored candidates yet" />;
  }
  return (
    <div className="flex flex-col gap-3">
      <ul
        className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-[#3f3f46]"
        aria-label="Bands"
      >
        {order.map((band, i) => (
          <li key={band} className="flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-sm"
              style={{ background: bandShade(i, order.length) }}
            />
            {labelFor(band)}
          </li>
        ))}
      </ul>
      <ul className="flex flex-col gap-2.5">
        {splits.map((split) => (
          <li key={split.key}>
            <div className="mb-1 flex items-baseline gap-2 text-[12.5px]">
              <span className="flex-1 text-[#3f3f46]">{label(split.key)}</span>
              <span className="text-[11px] text-[#a1a1aa]">
                {formatCount(split.total)} scored
              </span>
            </div>
            <div className="flex h-3 gap-[2px] overflow-hidden rounded-full bg-[#f0f0f2]">
              {order.map((band, i) => {
                const n = split.bands.find((b) => b.key === band)?.count ?? 0;
                if (!n) return null;
                return (
                  <div
                    key={band}
                    title={`${label(split.key)} · ${labelFor(band)}: ${formatCount(n)} (${formatRate(n / split.total)})`}
                    className="h-3 first:rounded-l-full last:rounded-r-full"
                    style={{
                      width: `${(n / split.total) * 100}%`,
                      background: bandShade(i, order.length),
                    }}
                  />
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function KpiRow({
  kpis,
  labels,
}: {
  readonly kpis: readonly Kpi[];
  readonly labels: Record<string, [string, string?]>;
}) {
  return (
    // Two balanced rows on a wide screen: 9 tiles as 5 + 4, 8 as 4 + 4.
    <div
      className={`grid gap-3 sm:grid-cols-2 md:grid-cols-3 ${kpis.length > 8 ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}
    >
      {kpis.map((k) => (
        <KpiTile
          key={k.key}
          label={labels[k.key]?.[0] ?? labelFor(k.key)}
          value={kpiValue(k)}
          change={k.previous === null ? undefined : k.change}
          hint={labels[k.key]?.[1]}
        />
      ))}
    </div>
  );
}

function days(value: number | null): string {
  if (value === null) return "—";
  if (value < 1) return "Same day";
  return `${value.toLocaleString("en-IN", { maximumFractionDigits: 1 })} days`;
}

/** Every breakdown of a tab as `section, field, key, count` rows. */
function breakdownRows(
  sections: Record<string, Record<string, unknown>>,
): (string | number)[][] {
  const rows: (string | number)[][] = [];
  for (const [section, fields] of Object.entries(sections)) {
    for (const [field, value] of Object.entries(fields)) {
      if (!Array.isArray(value)) continue;
      for (const item of value as { key: string; count: number }[]) {
        if (typeof item?.count === "number")
          rows.push([section, field, item.key, item.count]);
      }
    }
  }
  return rows;
}

/* ------------------------------------------------------------------------ */
/* People                                                                   */
/* ------------------------------------------------------------------------ */

const PEOPLE_KPIS: Record<string, [string, string?]> = {
  candidate_signups: ["Candidate sign-ups"],
  active_candidates: ["Opened the app", "in range"],
  applicants: ["Applied to a job", "in range"],
  candidates_hired: ["Hired", "in range"],
  candidate_accounts: ["Candidate accounts", "active, now"],
  profile_complete_rate: ["Profile complete", "of accounts"],
  scored_rate: ["Scored", "of accounts"],
  with_access_rate: ["With access now", "paid or college seat"],
  ever_applied_rate: ["Ever applied", "of accounts"],
};

const PEOPLE_STEPS: Record<string, string> = {
  signed_up: "Signed up",
  profile_complete: "Profile done",
  cv_confirmed: "CV confirmed",
  scored: "Scored",
  paid: "Paid or seat",
  applied: "Applied",
  hired: "Hired",
};

export function PeopleTab({ range }: { readonly range: RangeState }) {
  const [segment, setSegment] = useState<PeopleSegment>({});
  const segmented = Object.values(segment).some((v) => v !== undefined);
  const { data, isFetching, isLoading, error, refetch } =
    useGetAnalyticsPeopleQuery({ ...range.range, ...segment });
  const options = useKeptOptions(data, segmented, (d) => ({
    band: optionsOf(d.bands.overall),
  }));
  return (
    <div className="flex flex-col gap-4">
      <SegmentBar<PeopleSegment>
        value={segment}
        onChange={setSegment}
        fields={[
          {
            key: "work_status",
            label: "Work status",
            options: [
              { value: "FRESHER", label: labelFor("FRESHER") },
              { value: "EXPERIENCED", label: labelFor("EXPERIENCED") },
            ],
          },
          { key: "state", label: "State", options: STATE_OPTIONS },
          { key: "band", label: "Band", options: options.band ?? [] },
          {
            key: "college_linked",
            label: "Linked to a college",
            options: [
              { value: "true", label: "Yes" },
              { value: "false", label: "No" },
            ],
          },
        ]}
      />
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <Failed error={error} retry={refetch} />
      ) : (
        <div
          className={isFetching ? "opacity-60 transition-opacity" : undefined}
        >
          <People data={data} />
        </div>
      )}
    </div>
  );
}

function People({ data }: { readonly data: PeopleAnalytics }) {
  const { profile, work, wants, places, bands } = data;
  const bandOrder = bands.overall.map((b) => b.key);
  const exportAll = () =>
    downloadCsv(
      `analytics-people-${data.window.start}-${data.window.end}.csv`,
      ["section", "figure", "group", "count"],
      [
        ...data.kpis.map((k) => [
          "headline",
          k.key,
          "this_range",
          k.value ?? "",
        ]),
        ...data.journey.map((s) => [
          "journey",
          "signed_up_in_range",
          s.key,
          s.count,
        ]),
        ...breakdownRows({ profile, work, wants, places }),
        ...wants.pay_by_experience.map((m) => [
          "wants",
          "median_expected_pay_minor",
          m.key,
          m.median_minor ?? "",
        ]),
        ...bands.overall.map((b) => ["bands", "overall", b.key, b.count]),
      ],
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[720px] text-[12.5px] leading-[18px] text-[#71717a]">
          Who our candidates are and where they stall. Profile figures cover
          every active candidate account now; the journey and the movement
          figures cover the range above. Values shared by fewer than 10 people
          are grouped as Other.
        </p>
        <ExportButton onClick={exportAll} />
      </div>
      <KpiRow kpis={data.kpis} labels={PEOPLE_KPIS} />

      <ChartCard
        title="Journey of this range's sign-ups"
        subtitle="Of the candidates who signed up in range, how many have since reached each step"
      >
        <Funnel
          basis="first"
          stages={data.journey.map((s) => ({
            key: s.key,
            label: PEOPLE_STEPS[s.key] ?? labelFor(s.key),
            value: s.count,
          }))}
        />
        <div className="border-t border-[#ededf0] pt-3">
          <p className="mb-2 text-[11.5px] text-[#a1a1aa]">
            Median time from sign-up, shown once 10 or more have reached the
            step
          </p>
          <StatRow
            items={[
              {
                label: "Sign-up to first score",
                value: days(data.median_days_to_score),
              },
              {
                label: "Sign-up to first application",
                value: days(data.median_days_to_first_application),
              },
            ]}
          />
        </div>
      </ChartCard>

      <SectionTitle note="every active candidate account">
        Who they are
      </SectionTitle>
      <Grid cols={3}>
        <ChartCard title="Work status">
          <Bars items={profile.work_status} />
        </ChartCard>
        <ChartCard title="Experience">
          <Bars items={profile.experience} />
        </ChartCard>
        <ChartCard title="Currently employed">
          <Bars items={profile.currently_employed} />
        </ChartCard>
        <ChartCard title="Highest education">
          <Bars items={profile.education} />
        </ChartCard>
        <ChartCard
          title="Course finished"
          subtitle="When the highest course ended — recency, never an age"
        >
          <Bars items={profile.graduation_recency} />
        </ChartCard>
        <ChartCard title="Course type">
          <Bars items={profile.course_type} />
        </ChartCard>
      </Grid>
      <Grid>
        <ChartCard title="Top courses">
          <Bars items={profile.courses} free />
        </ChartCard>
        <ChartCard title="Top specialisations">
          <Bars items={profile.specializations} free />
        </ChartCard>
      </Grid>

      <SectionTitle note="from the career profile">
        Field and skills
      </SectionTitle>
      <Grid>
        <ChartCard
          title="Top skills"
          subtitle="Candidates listing each skill; shares are of all skills listed"
        >
          <Bars items={work.skills} free />
        </ChartCard>
        <div className="flex flex-col gap-4">
          <ChartCard title="Industries">
            <Bars items={work.industries} free />
          </ChartCard>
          <ChartCard title="Departments">
            <Bars items={work.departments} free />
          </ChartCard>
        </div>
        <ChartCard title="Role categories">
          <Bars items={work.role_categories} free />
        </ChartCard>
        <ChartCard title="Job roles">
          <Bars items={work.job_roles} free />
        </ChartCard>
      </Grid>

      <SectionTitle note="what candidates ask for">What they want</SectionTitle>
      <Grid>
        <ChartCard title="Expected pay, a year">
          <Bars items={wants.expected_pay} />
        </ChartCard>
        <ChartCard
          title="Median expected pay by experience"
          subtitle="INR a year. Shown for a group of 10 or more."
        >
          {wants.pay_by_experience.length === 0 ? (
            <EmptyChart text="No one has given an expected pay yet" />
          ) : (
            <StatRow
              items={wants.pay_by_experience.map((m) => ({
                label: labelFor(m.key),
                value:
                  m.median_minor === null
                    ? "—"
                    : formatMoney(m.median_minor, { compact: true }),
                hint: `${formatCount(m.count)} people`,
              }))}
            />
          )}
        </ChartCard>
        <ChartCard title="Notice period">
          <Bars items={wants.notice_period} />
        </ChartCard>
        <ChartCard title="Open to relocating">
          <Bars items={wants.open_to_relocation} />
        </ChartCard>
        <ChartCard
          title="Work mode wanted"
          subtitle="A candidate may pick more than one; shares are of all picks"
        >
          <Bars items={wants.work_modes} />
        </ChartCard>
        <ChartCard
          title="Job type wanted"
          subtitle="A candidate may pick more than one; shares are of all picks"
        >
          <Bars items={wants.job_types} />
        </ChartCard>
        <ChartCard title="Roles wanted">
          <Bars items={wants.preferred_roles} free />
        </ChartCard>
        <ChartCard title="Industries wanted">
          <Bars items={wants.preferred_industries} free />
        </ChartCard>
      </Grid>

      <SectionTitle>Where they are</SectionTitle>
      <Grid>
        <ChartCard title="State">
          <Bars items={places.states} free />
        </ChartCard>
        <ChartCard title="City">
          <Bars items={places.cities} free />
        </ChartCard>
        <ChartCard title="Where they want to work">
          <Bars items={places.preferred_locations} free />
        </ChartCard>
        <ChartCard title="App language">
          <Bars items={places.locales} />
        </ChartCard>
      </Grid>

      <SectionTitle note="bands only, never a score">Score bands</SectionTitle>
      <Grid cols={3}>
        <ChartCard title="All scored candidates">
          <Bars items={bands.overall} />
        </ChartCard>
        <ChartCard
          title="By experience"
          subtitle="Groups of 10 or more scored candidates"
        >
          <BandSplits splits={bands.by_experience} order={bandOrder} />
        </ChartCard>
        <ChartCard
          title="By education"
          subtitle="Groups of 10 or more scored candidates"
        >
          <BandSplits splits={bands.by_education} order={bandOrder} />
        </ChartCard>
      </Grid>

      <PeopleDeeper data={data} />
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Employers                                                                */
/* ------------------------------------------------------------------------ */

const EMPLOYER_KPIS: Record<string, [string, string?]> = {
  employer_signups: ["Employer sign-ups"],
  jobs_published: ["Jobs published"],
  employers_hiring: ["Employers who hired", "in range"],
  employers_revealing: ["Employers who opened a profile", "in range"],
  organisations: ["Employer organisations", "now"],
  verified: ["Verified", "now"],
  paying: ["Paying", "now"],
  with_live_job: ["With a live job", "now"],
};

const EMPLOYER_STEPS: Record<string, string> = {
  signed_up: "Signed up",
  kyb_submitted: "KYB sent",
  verified: "Verified",
  first_job: "First job",
  paid: "Paid",
  first_reveal: "First profile",
  first_hire: "First hire",
};

export function EmployersTab({ range }: { readonly range: RangeState }) {
  const [segment, setSegment] = useState<EmployerSegment>({});
  const segmented = Object.values(segment).some((v) => v !== undefined);
  const { data, isFetching, isLoading, error, refetch } =
    useGetAnalyticsEmployersQuery({ ...range.range, ...segment });
  const options = useKeptOptions(data, segmented, (d) => ({
    employer_type: optionsOf(d.profile.employer_types),
    industry: optionsOf(d.profile.industries),
    size: optionsOf(d.profile.sizes),
    kyb_status: optionsOf(d.profile.kyb_status),
  }));
  return (
    <div className="flex flex-col gap-4">
      <SegmentBar<EmployerSegment>
        value={segment}
        onChange={setSegment}
        fields={[
          {
            key: "employer_type",
            label: "Type",
            options: options.employer_type ?? [],
          },
          {
            key: "industry",
            label: "Industry",
            options: options.industry ?? [],
          },
          { key: "size", label: "Size", options: options.size ?? [] },
          { key: "state", label: "State", options: STATE_OPTIONS },
          {
            key: "kyb_status",
            label: "Verification",
            options: options.kyb_status ?? [],
          },
        ]}
      />
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <Failed error={error} retry={refetch} />
      ) : (
        <div
          className={isFetching ? "opacity-60 transition-opacity" : undefined}
        >
          <Employers data={data} range={range} segment={segment} />
        </div>
      )}
    </div>
  );
}

function Employers({
  data,
  range,
  segment,
}: {
  readonly data: EmployersAnalytics;
  readonly range: RangeState;
  readonly segment: EmployerSegment;
}) {
  const { profile, jobs } = data;
  const exportAll = () =>
    downloadCsv(
      `analytics-employers-${data.window.start}-${data.window.end}.csv`,
      ["section", "figure", "group", "count"],
      [
        ...data.kpis.map((k) => [
          "headline",
          k.key,
          "this_range",
          k.value ?? "",
        ]),
        ...data.journey.map((s) => [
          "journey",
          "signed_up_in_range",
          s.key,
          s.count,
        ]),
        ...breakdownRows({ profile, jobs }),
      ],
    );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[720px] text-[12.5px] leading-[18px] text-[#71717a]">
          Which employers hire here and what they post. Organisation figures
          cover every employer now; the job mix covers jobs first published in
          the range above. Place comes from an approved verification.
        </p>
        <ExportButton onClick={exportAll} />
      </div>
      <KpiRow kpis={data.kpis} labels={EMPLOYER_KPIS} />

      <ChartCard
        title="Journey of this range's sign-ups"
        subtitle="Of the employers who signed up in range, how many have since reached each step"
      >
        <Funnel
          basis="first"
          stages={data.journey.map((s) => ({
            key: s.key,
            label: EMPLOYER_STEPS[s.key] ?? labelFor(s.key),
            value: s.count,
          }))}
        />
        <div className="border-t border-[#ededf0] pt-3">
          <p className="mb-2 text-[11.5px] text-[#a1a1aa]">
            Median time from sign-up, shown once 10 or more have reached the
            step
          </p>
          <StatRow
            items={[
              {
                label: "Sign-up to verified",
                value: days(data.median_days_to_verify),
              },
              {
                label: "Sign-up to first job",
                value: days(data.median_days_to_first_job),
              },
            ]}
          />
        </div>
      </ChartCard>

      <SectionTitle note="every employer organisation">
        Who they are
      </SectionTitle>
      <Grid cols={3}>
        <ChartCard title="Type of organisation">
          <Bars items={profile.employer_types} />
        </ChartCard>
        <ChartCard title="Industry">
          <Bars items={profile.industries} />
        </ChartCard>
        <ChartCard title="Size">
          <Bars items={profile.sizes} />
        </ChartCard>
        <ChartCard title="State">
          <Bars items={profile.states} />
        </ChartCard>
        <ChartCard title="City">
          <Bars items={profile.cities} free />
        </ChartCard>
        <ChartCard title="Verification">
          <Bars items={profile.kyb_status} />
        </ChartCard>
        <ChartCard title="Team size" subtitle="Active members per organisation">
          <Bars items={profile.team_sizes} />
        </ChartCard>
        <ChartCard
          title="Team roles"
          subtitle="Active members, all organisations"
        >
          <Bars items={profile.team_roles} />
        </ChartCard>
        <ChartCard title="Account status">
          <Bars items={profile.status} />
        </ChartCard>
      </Grid>

      <SectionTitle
        note={`${formatCount(jobs.published)} jobs first published in range`}
      >
        What they post
      </SectionTitle>
      <ChartCard title="Job settings at a glance">
        <StatRow
          items={[
            { label: "Jobs published", value: formatCount(jobs.published) },
            {
              label: "Pay shown to candidates",
              value: formatRate(jobs.salary_disclosed_rate),
            },
            {
              label: "With a minimum band",
              value: formatRate(jobs.with_minimum_score_rate),
            },
          ]}
        />
      </ChartCard>
      <Grid cols={3}>
        <ChartCard title="Job type">
          <Bars items={jobs.job_types} />
        </ChartCard>
        <ChartCard title="Employment type">
          <Bars items={jobs.employment_types} />
        </ChartCard>
        <ChartCard title="Work mode">
          <Bars items={jobs.work_modes} />
        </ChartCard>
        <ChartCard
          title="Offered pay, a year"
          subtitle="Middle of the posted range"
        >
          <Bars items={jobs.offered_pay} />
        </ChartCard>
        <ChartCard title="Experience asked for">
          <Bars items={jobs.experience} />
        </ChartCard>
        <ChartCard title="Minimum education">
          <Bars items={jobs.education_minimum} />
        </ChartCard>
        <ChartCard title="Openings per job">
          <Bars items={jobs.openings} />
        </ChartCard>
        <ChartCard title="How candidates apply">
          <Bars items={jobs.application_method} />
        </ChartCard>
        <ChartCard title="Screening questions">
          <Bars items={jobs.screening} />
        </ChartCard>
        <ChartCard title="Hiring priority">
          <Bars items={jobs.priority} />
        </ChartCard>
        <ChartCard title="Hiring timeline">
          <Bars items={jobs.timeline} />
        </ChartCard>
        <ChartCard title="Listing">
          <Bars items={jobs.visibility} />
        </ChartCard>
      </Grid>
      <Grid>
        <ChartCard title="Job locations">
          <Bars items={jobs.locations} free />
        </ChartCard>
        <ChartCard title="Job industries" subtitle="As typed on the posting">
          <Bars items={jobs.industries} free />
        </ChartCard>
      </Grid>

      <EmployersDeeper data={data} />

      <SectionTitle note="figures for the range above">
        Every employer
      </SectionTitle>
      <EmployerTableCard range={range} segment={segment} />
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Segments (2026-12-02)                                                    */
/* ------------------------------------------------------------------------ */

type Option = { value: string; label: string };

const STATE_OPTIONS: Option[] = INDIAN_STATES.map((s) => ({
  value: s.code,
  label: s.name,
}));

/** A row of selects that narrow a tab to one kind of candidate or employer. */
function SegmentBar<T extends Record<string, string | boolean | undefined>>({
  fields,
  value,
  onChange,
}: {
  readonly fields: readonly {
    key: keyof T & string;
    label: string;
    options: readonly Option[];
  }[];
  readonly value: T;
  readonly onChange: (next: T) => void;
}) {
  const active = Object.values(value).some((v) => v !== undefined);
  return (
    <div
      className="flex flex-wrap items-end gap-3 rounded-2xl border border-[#ededf0] bg-[#fafafa] px-4 py-3.5"
      role="group"
      aria-label="Narrow these figures"
    >
      <span className="mr-1 self-center rounded-full bg-white px-2.5 py-1 text-[12.5px] font-medium text-[#3f3f46] ring-1 ring-[#e7e7ea]">
        Show only
      </span>
      {fields.map((f) => (
        <label key={f.key} className="flex flex-col gap-1">
          <span className="text-[11.5px] text-[#71717a]">{f.label}</span>
          <select
            value={value[f.key] === undefined ? "" : String(value[f.key])}
            onChange={(e) =>
              onChange({
                ...value,
                [f.key]:
                  e.target.value === ""
                    ? undefined
                    : parseValue(e.target.value),
              })
            }
            className="h-8 w-[160px] truncate rounded-full border border-[#e7e7ea] bg-white px-3 text-[12.5px] text-[#18181b] focus-visible:outline-2 focus-visible:outline-[#18181b]"
          >
            <option value="">All</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {active && (
        <button
          type="button"
          onClick={() => onChange({} as T)}
          className="h-8 self-end rounded-full px-3 text-[12.5px] font-medium text-[#18181b] underline-offset-2 hover:bg-white hover:underline"
        >
          Clear
        </button>
      )}
    </div>
  );
}

function parseValue(raw: string): string | boolean {
  return raw === "true" ? true : raw === "false" ? false : raw;
}

function optionsOf(items: readonly Breakdown[]): Option[] {
  return items
    .filter((i) => !NOT_GIVEN_KEYS.has(i.key) && i.key !== "OTHER")
    .map((i) => ({ value: i.key, label: labelFor(i.key) }));
}

/**
 * The choices a select offers are taken from the unsegmented figures and
 * kept, so narrowing to one industry does not leave only that industry to
 * pick from.
 */
function useKeptOptions<D>(
  data: D | undefined,
  segmented: boolean,
  derive: (d: D) => Record<string, Option[]>,
) {
  const [kept, setKept] = useState<{
    source: D;
    options: Record<string, Option[]>;
  } | null>(null);
  if (data && !segmented && kept?.source !== data)
    setKept({ source: data, options: derive(data) });
  return kept?.options ?? {};
}

/* ------------------------------------------------------------------------ */
/* People: what employers see, quality, return, supply against demand       */
/* ------------------------------------------------------------------------ */

const VISIBILITY_LABELS: Record<string, string> = {
  SEARCH_APPEARANCE: "Appeared in a search",
  PROFILE_VIEW: "Profile opened",
  APPLICATION_VIEW: "Application opened",
  SAVED: "Saved by an employer",
  SHORTLISTED: "Shortlisted",
  INVITED: "Invited to apply",
  MESSAGE_SENT: "Messaged",
  EMAIL_OPENED: "Opened an employer's email",
};

function PeopleDeeper({ data }: { readonly data: PeopleAnalytics }) {
  const { visibility, quality, retention, supply_demand: supply } = data;
  return (
    <>
      <SectionTitle note="from candidates' own insight counters, in range">
        What employers do with profiles
      </SectionTitle>
      <ChartCard
        title="Seen by employers"
        subtitle={`${formatRate(visibility.viewed_rate)} of these candidates had their profile opened in range. The median is per person reached, shown for 10 or more.`}
      >
        <FigureTable
          columns={[
            { key: "what", label: "What happened" },
            { key: "total", label: "Times", align: "right" },
            { key: "reached", label: "People", align: "right" },
            { key: "median", label: "Median each", align: "right" },
          ]}
          rows={visibility.rows.map((r) => ({
            what: VISIBILITY_LABELS[r.key] ?? labelFor(r.key),
            total: formatCount(r.total),
            reached: formatCount(r.reached),
            median:
              r.median_per_person === null
                ? "—"
                : formatAverage(r.median_per_person),
          }))}
        />
      </ChartCard>

      <SectionTitle note="in range">CVs, flags and requests</SectionTitle>
      <Grid cols={3}>
        <ChartCard
          title="Where CVs come from"
          subtitle="Resume versions created"
        >
          <Bars items={quality.cv_sources} hideNotGiven={false} />
        </ChartCard>
        <ChartCard
          title="Reading uploaded files"
          subtitle="Files uploaded, by how reading them went"
        >
          <Bars items={quality.parses} hideNotGiven={false} />
        </ChartCard>
        <ChartCard title="Why reading failed">
          <Bars items={quality.parse_failures} hideNotGiven={false} />
        </ChartCard>
        <ChartCard
          title="Integrity flags raised"
          subtitle={`${formatCount(quality.held_back)} hidden from employers right now`}
        >
          <Bars items={quality.signals} hideNotGiven={false} />
        </ChartCard>
        <ChartCard
          title="Privacy requests"
          subtitle={`${quality.privacy_per_1000 === null ? "—" : quality.privacy_per_1000.toFixed(1)} per 1,000 candidates`}
        >
          <Bars items={quality.privacy_requests} hideNotGiven={false} />
        </ChartCard>
        <ChartCard
          title="Help requests"
          subtitle={`${quality.support_per_1000 === null ? "—" : quality.support_per_1000.toFixed(1)} per 1,000 candidates`}
        >
          <Bars items={quality.support_topics} hideNotGiven={false} />
        </ChartCard>
      </Grid>

      <SectionTitle note="weekly sign-up groups ending with the range">
        Do they come back
      </SectionTitle>
      <ChartCard
        title="Return after signing up"
        subtitle="Share of each week's sign-ups who opened the app in that week after their own sign-up day. Blank until the week has passed for 10 or more of them."
      >
        <CohortGrid cohorts={retention} />
      </ChartCard>

      <SectionTitle note="free text on both sides, matched by spelling; approximate">
        Supply and demand
      </SectionTitle>
      <Grid>
        <ChartCard
          title="Cities"
          subtitle="Candidates who live there against live jobs placed there"
        >
          <SupplyTable rows={supply.cities} keyLabel="City" />
        </ChartCard>
        <ChartCard
          title="Skills"
          subtitle="Candidates listing a skill against live jobs asking for it"
        >
          <SupplyTable rows={supply.skills} keyLabel="Skill" />
        </ChartCard>
      </Grid>
    </>
  );
}

/** Weeks down, weeks-after across; each cell shaded by its share, the number always printed. */
function CohortGrid({
  cohorts,
}: {
  readonly cohorts: readonly RetentionCohort[];
}) {
  const weeks = ["1", "2", "4", "8"];
  if (cohorts.length === 0)
    return <EmptyChart text="Nobody signed up in these weeks" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] border-separate border-spacing-[3px] text-[12.5px]">
        <thead>
          <tr className="text-[11.5px] text-[#71717a]">
            <th className="px-2 py-1 text-left font-medium">
              Signed up in week of
            </th>
            <th className="px-2 py-1 text-right font-medium">People</th>
            {weeks.map((w) => (
              <th key={w} className="px-2 py-1 text-center font-medium">
                Week {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...cohorts].reverse().map((c) => (
            <tr key={c.week_start}>
              <td className="px-2 py-1.5 text-[#3f3f46]">
                {formatDay(c.week_start)}
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums text-[#18181b]">
                {formatCount(c.size)}
              </td>
              {weeks.map((w) => {
                const v = c.returned[w];
                return (
                  <td
                    key={w}
                    className="rounded-md px-2 py-1.5 text-center tabular-nums"
                    style={
                      v === null || v === undefined
                        ? { background: "#f4f4f5", color: "#a3aab8" }
                        : {
                            background: retentionShade(v),
                            color: v > 0.45 ? "#fff" : "#18181b",
                          }
                    }
                    title={
                      v === null || v === undefined
                        ? "Not enough people yet"
                        : `${formatRate(v)} came back`
                    }
                  >
                    {v === null || v === undefined ? "–" : formatRate(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The largest `n`, the rest summed as one "All other" row. */
function topWithOther(items: readonly Breakdown[], n: number): Breakdown[] {
  if (items.length <= n + 1) return [...items];
  const rest = items.slice(n).reduce((t, i) => t + i.count, 0);
  return [...items.slice(0, n), { key: "ALL_OTHER", count: rest }];
}

/** One hue, light to dark, as the share rises. */
function retentionShade(share: number): string {
  const steps = [
    "#eaf2fc",
    "#c9def6",
    "#9cc2ef",
    "#5f9ee4",
    "#2a78d6",
    "#1c5cab",
  ];
  return steps[Math.min(steps.length - 1, Math.floor(share * steps.length))];
}

function SupplyTable({
  rows,
  keyLabel,
}: {
  readonly rows: readonly SupplyDemandRow[];
  readonly keyLabel: string;
}) {
  return (
    <FigureTable
      columns={[
        { key: "key", label: keyLabel },
        { key: "candidates", label: "Candidates", align: "right" },
        { key: "jobs", label: "Live jobs", align: "right" },
        { key: "per", label: "Jobs per 100", align: "right" },
      ]}
      rows={rows.map((r) => ({
        key: r.key,
        candidates:
          r.candidates === null ? "Under 10" : formatCount(r.candidates),
        jobs: formatCount(r.live_jobs),
        per: r.candidates
          ? ((r.live_jobs * 100) / r.candidates).toFixed(1)
          : "—",
      }))}
      empty="Nothing to compare yet"
    />
  );
}

/* ------------------------------------------------------------------------ */
/* Employers: outcomes, pace, the reveal, paying, trust                     */
/* ------------------------------------------------------------------------ */

function EmployersDeeper({ data }: { readonly data: EmployersAnalytics }) {
  const {
    outcomes,
    responsiveness: pace,
    discovery,
    subscriptions: subs,
    trust,
  } = data;
  return (
    <>
      <SectionTitle
        note={`${formatCount(outcomes.published)} jobs first published in range`}
      >
        What happens to their jobs
      </SectionTitle>
      <StatRow
        size="lg"
        items={[
          {
            label: "No applicant in first week",
            value: formatCount(outcomes.none_in_first_week),
            hint: `of ${formatCount(outcomes.week_old)} jobs a week old`,
            tone:
              outcomes.week_old &&
              outcomes.none_in_first_week / outcomes.week_old > 0.3
                ? "warn"
                : "default",
          },
          {
            label: "Time to first applicant",
            value: formatHours(outcomes.median_hours_to_first_applicant),
            hint: "Median",
          },
          {
            label: "Applicants per job",
            value: formatAverage(outcomes.median_applicants_per_job),
            hint: "Median",
          },
          { label: "Led to a hire", value: formatCount(outcomes.with_hire) },
          {
            label: "Closed with no hire",
            value: formatCount(outcomes.closed_without_hire),
          },
        ]}
      />
      <Grid>
        <ChartCard
          title="Applicants by band"
          subtitle="Applications made in range, by the applicant's band"
        >
          <Bars items={outcomes.applicant_bands} hideNotGiven={false} />
        </ChartCard>
        <ChartCard title="How applications ended" subtitle="In range">
          <Bars items={pace.endings} hideNotGiven={false} />
        </ChartCard>
      </Grid>

      <SectionTitle note="medians, shown for 10 or more">
        How quickly they respond
      </SectionTitle>
      <Grid>
        <ChartCard
          title="Time each step took"
          subtitle="From the step before, for steps taken in range"
        >
          <StatRow
            items={[
              {
                label: "First action on an application",
                value: formatHours(pace.median_hours_to_first_action),
              },
              ...pace.steps.map((s) => ({
                label: `To ${labelFor(s.key.toLowerCase()).toLowerCase()}`,
                value: formatHours(s.median_hours),
                hint: `${formatCount(s.count)} moves`,
              })),
            ]}
          />
          <p className="text-[12px] text-[#a1a1aa]">
            {formatRate(pace.expired_rate)} of applications that ended in range
            expired with no answer.
          </p>
        </ChartCard>
        <ChartCard
          title="Messages to applicants"
          subtitle="Sent in range, by kind"
        >
          <Bars items={pace.messages} hideNotGiven={false} />
        </ChartCard>
      </Grid>

      <SectionTitle note="in range">Search and the shortlist</SectionTitle>
      <StatRow
        size="lg"
        items={[
          {
            label: "Profiles opened",
            value: formatCount(discovery.reveals),
            hint: "Distinct people per organisation",
          },
          {
            label: "Organisations opening",
            value: formatCount(discovery.revealing),
          },
          {
            label: "Per paying employer",
            value:
              discovery.reveals_per_paying === null
                ? "—"
                : discovery.reveals_per_paying.toFixed(1),
            hint: `${formatCount(discovery.paying)} paying now`,
          },
          {
            label: "Unusual viewing alerts",
            value: formatCount(discovery.anomaly_flags),
            tone: discovery.anomaly_flags > 0 ? "warn" : "default",
          },
          {
            label: "Saved to a shortlist",
            value: formatCount(discovery.saved),
          },
          { label: "Invited", value: formatCount(discovery.invited) },
          {
            label: "Invitations accepted",
            value: formatRate(discovery.acceptance_rate),
            hint: `${formatCount(discovery.accepted)} yes, ${formatCount(discovery.declined)} no`,
          },
        ]}
      />

      <SectionTitle>Paying and renewing</SectionTitle>
      <Grid>
        <ChartCard
          title="Subscriptions"
          subtitle="Employer organisations; moves counted in range"
        >
          <StatRow
            items={[
              { label: "Paying now", value: formatCount(subs.paying) },
              {
                label: "Renew on their own",
                value: formatRate(subs.auto_renew_rate),
                hint: "Of those paying",
              },
              { label: "Started, in range", value: formatCount(subs.started) },
              { label: "Renewed, in range", value: formatCount(subs.renewed) },
              {
                label: "Lapsed, in range",
                value: formatCount(subs.lapsed),
                tone: subs.lapsed > 0 ? "warn" : "default",
              },
              {
                label: "Cancelled, in range",
                value: formatCount(subs.cancelled),
              },
              {
                label: "Paying, did nothing",
                value: formatCount(subs.quiet),
                hint: "No job, profile or move in range",
                tone: subs.quiet > 0 ? "warn" : "default",
              },
            ]}
          />
        </ChartCard>
        <ChartCard title="Paying now, by plan">
          <Bars items={topWithOther(subs.by_plan, 8)} hideNotGiven={false} />
        </ChartCard>
      </Grid>

      <SectionTitle>Trust</SectionTitle>
      <StatRow
        size="lg"
        items={[
          {
            label: "Hire disputes per 100 hires",
            value:
              trust.disputes_per_100_hires === null
                ? "—"
                : trust.disputes_per_100_hires.toFixed(1),
            hint: `${formatCount(trust.hires)} hires in range`,
          },
          {
            label: "Suspended now",
            value: formatCount(trust.suspended),
            tone: trust.suspended > 0 ? "warn" : "default",
          },
          {
            label: "Verification sent back",
            value: formatRate(trust.send_back_rate),
            hint: "Of decisions in range",
          },
          {
            label: "Verification rejected",
            value: formatRate(trust.rejection_rate),
            hint: "Of decisions in range",
          },
          {
            label: "Time to a verification decision",
            value: formatHours(trust.median_hours_to_review),
            hint: "Median",
          },
        ]}
      />
      <Grid>
        <ChartCard title="Disputes" subtitle="Raised in range, by kind">
          <Bars items={trust.disputes} hideNotGiven={false} />
        </ChartCard>
        <ChartCard title="Verification decisions" subtitle="In range">
          <Bars items={trust.decisions} hideNotGiven={false} />
        </ChartCard>
      </Grid>
    </>
  );
}

/* ------------------------------------------------------------------------ */
/* The employer table                                                       */
/* ------------------------------------------------------------------------ */

const PAGE_SIZE = 25;

const COLUMNS: readonly {
  key: string;
  label: string;
  sort?: EmployerTableSort;
  align?: "right";
}[] = [
  { key: "name", label: "Organisation", sort: "name" },
  { key: "place", label: "Place" },
  { key: "kyb", label: "Verification" },
  { key: "plan", label: "Plan" },
  { key: "live_jobs", label: "Live jobs", sort: "live_jobs", align: "right" },
  {
    key: "applications",
    label: "Applications",
    sort: "applications",
    align: "right",
  },
  { key: "reveals", label: "Profiles opened", sort: "reveals", align: "right" },
  { key: "hires", label: "Hires", sort: "hires", align: "right" },
  {
    key: "last_active",
    label: "Last active",
    sort: "last_active",
    align: "right",
  },
  { key: "signed_up", label: "Signed up", sort: "signed_up", align: "right" },
];

function shortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

function useDebounced(value: string, ms = 300): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function EmployerTableCard({
  range,
  segment,
}: {
  readonly range: RangeState;
  readonly segment: EmployerSegment;
}) {
  const [sort, setSort] = useState<EmployerTableSort>("applications");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  // A page number belongs to the filters it was turned under: change one
  // and the table starts from the top again.
  const filters = `${q}|${sort}|${order}|${range.range.start ?? ""}|${range.range.end ?? ""}|${JSON.stringify(segment)}`;
  const [paging, setPaging] = useState({ filters, page: 0 });
  const page = paging.filters === filters ? paging.page : 0;
  const setPage = (next: (p: number) => number) =>
    setPaging({ filters, page: next(page) });

  const args = useMemo(
    () => ({
      ...range.range,
      ...segment,
      sort,
      order,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
      ...(q ? { q } : {}),
    }),
    [range.range, segment, sort, order, page, q],
  );
  const { data, isFetching, error, refetch } =
    useGetAnalyticsEmployerTableQuery(args);

  const choose = (next: EmployerTableSort) => {
    if (next === sort) setOrder(order === "desc" ? "asc" : "desc");
    else {
      setSort(next);
      setOrder(next === "name" ? "asc" : "desc");
    }
  };

  const exportPage = (rows: readonly EmployerTableRow[]) =>
    downloadCsv(
      `analytics-employers-table-${data?.window.start}-${data?.window.end}.csv`,
      [
        "organisation",
        "type",
        "industry",
        "size",
        "state",
        "city",
        "verification",
        "status",
        "plan",
        "live_jobs",
        "jobs_published",
        "applications",
        "profiles_opened",
        "hires",
        "disputes",
        "last_active",
        "signed_up",
      ],
      rows.map((r) => [
        r.name,
        r.employer_type,
        r.industry,
        r.size,
        r.state,
        r.city,
        r.kyb_status,
        r.status,
        r.plan_code,
        r.live_jobs,
        r.jobs_published,
        r.applications,
        r.reveals,
        r.hires,
        r.disputes,
        r.last_active_at,
        r.signed_up_at,
      ]),
    );

  return (
    <section className={`${CARD} flex flex-col gap-4 p-5`}>
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-medium text-[#18181b]">
            Employers, one row each
          </h3>
          <p className="mt-0.5 text-[12px] text-[#71717a]">
            Applications, profiles opened and hires are for the range above.
            Sort by any column with an arrow.
          </p>
        </div>
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onClear={() => setSearch("")}
          placeholder="Search organisations"
          containerClassName="w-full sm:w-[240px]"
          maxLength={100}
        />
        <ExportButton onClick={() => exportPage(data?.rows ?? [])} />
      </header>
      {error ? (
        <Failed error={error} retry={refetch} />
      ) : (
        <div
          className={`overflow-x-auto transition-opacity ${isFetching ? "opacity-60" : ""}`}
        >
          <table className="w-full min-w-[880px] text-[12.5px]">
            <thead>
              <tr className="border-b border-[#ededf0] text-[11.5px] text-[#71717a]">
                {COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    className={`px-2 py-2 font-medium ${c.align === "right" ? "text-right" : "text-left"}`}
                    aria-sort={
                      c.sort === sort
                        ? order === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                  >
                    {c.sort ? (
                      <button
                        type="button"
                        onClick={() => choose(c.sort as EmployerTableSort)}
                        className={`inline-flex items-center gap-1 hover:text-[#18181b] ${c.sort === sort ? "font-semibold text-[#18181b]" : ""}`}
                      >
                        {c.label}
                        {c.sort === sort &&
                          (order === "asc" ? (
                            <ArrowUp className="h-3 w-3" />
                          ) : (
                            <ArrowDown className="h-3 w-3" />
                          ))}
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(data?.rows ?? []).map((r) => (
                <tr
                  key={r.tenant_id}
                  className="border-b border-[#f2f2f4] last:border-0 hover:bg-[#fafafa]"
                >
                  <td className="max-w-[220px] px-2 py-2">
                    <div
                      className="truncate font-medium text-[#18181b]"
                      title={r.name}
                    >
                      {r.name || "Unnamed"}
                    </div>
                    <div className="truncate text-[11px] text-[#a1a1aa]">
                      {[
                        r.industry && labelFor(r.industry),
                        r.employer_type && labelFor(r.employer_type),
                      ]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                      {r.status === "SUSPENDED" && (
                        <span className="ml-1 font-semibold text-[#b43e45]">
                          Suspended
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2 text-[#3f3f46]">
                    {[r.city, r.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-2 py-2 text-[#3f3f46]">
                    {labelFor(r.kyb_status)}
                  </td>
                  <td className="px-2 py-2 text-[#3f3f46]">
                    {r.plan_code ?? (
                      <span className="text-[#a1a1aa]">None</span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {formatCount(r.live_jobs)}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {formatCount(r.applications)}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {formatCount(r.reveals)}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {formatCount(r.hires)}
                  </td>
                  <td className="px-2 py-2 text-right text-[#3f3f46]">
                    {shortDate(r.last_active_at)}
                  </td>
                  <td className="px-2 py-2 text-right text-[#3f3f46]">
                    {shortDate(r.signed_up_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && data.rows.length === 0 && (
            <EmptyChart
              text={q ? "No organisation matches" : "No employers yet"}
            />
          )}
        </div>
      )}
      <footer className="flex items-center justify-between text-[12px] text-[#71717a]">
        <span>
          {data && data.rows.length > 0
            ? `Showing ${formatCount(page * PAGE_SIZE + 1)}–${formatCount(page * PAGE_SIZE + data.rows.length)}`
            : ""}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page === 0 || isFetching}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="rounded-lg border border-[#e4e4e7] px-3 py-1.5 font-medium text-[#3f3f46] disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={!data?.has_more || isFetching}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-[#e4e4e7] px-3 py-1.5 font-medium text-[#3f3f46] disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </footer>
    </section>
  );
}
