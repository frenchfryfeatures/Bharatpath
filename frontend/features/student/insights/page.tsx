"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  BarChart3,
  Building2,
  ChevronRight,
  Eye,
  MousePointerClick,
  Search,
  Sparkles,
} from "lucide-react";
import { BackLink } from "@/components/common/back-link";
import { StudentPage } from "@/features/student/shell";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { useProfileInsightsQuery, useLazyInsightApplicationsQuery } from "./api";
import {
  activityMetrics,
  chartData,
  comparison,
  indiaDate,
  insightLabels,
  insightsSummary,
  visibleActions,
  type ActivityKey,
  type InsightApplication,
  type ProfileInsights,
} from "./types";

const card = "min-w-0 rounded-2xl border border-[#E7E3DC] bg-white p-5 shadow-[0_3px_12px_#15234405] sm:p-6";
const muted = "text-[13px] leading-5 text-[#59677C]";
const link = "inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[#5F4DB2] hover:underline";
const icons = { views: Eye, search: Search, actions: MousePointerClick };

export function ProfileInsightsCard() {
  const { data, isLoading } = useProfileInsightsQuery(30, { refetchOnMountOrArgChange: 60 });
  return (
    <Link
      href="/student/profile/insights"
      className="flex items-center gap-4 rounded-2xl border border-[#E5DFF7] bg-[#F6F4FD] p-4 hover:border-[#8875CD]"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-[#604BB5]">
        <BarChart3 size={22} />
      </span>
      <div className="flex-1">
        <strong>Profile Insights</strong>
        <p className={muted}>
          {data?.enabled && data.views
            ? data.views.current + " profile views in the last 30 days"
            : isLoading
              ? "Loading activity…"
              : "Explore recruiter activity and profile updates"}
        </p>
      </div>
      <ChevronRight size={18} />
    </Link>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h2 className="text-[17px] font-semibold tracking-tight text-[#101E35]">{children}</h2>;
}

function Activity({ data }: { data: ProfileInsights }) {
  const [selected, select] = useState<ActivityKey | null>(null);
  const [day, setDay] = useState<number | null>(null);
  const metrics = activityMetrics.filter((m) => data[m.key]);
  const metric =
    metrics.find((m) => m.key === selected) ?? metrics.find((m) => data[m.key]?.current) ?? metrics[0];
  if (!metric) return null;
  const { daily, peak, index, date } = chartData(data, metric.key, day);
  const summary = insightsSummary(data);
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Heading>Recruiter activity</Heading>
        <p className={muted}>Compared with the previous {data.days} days</p>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {metrics.map(({ key, label, color }) => {
          const value = data[key]!;
          const Icon = icons[key];
          const active = metric.key === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => {
                select(key);
                setDay(null);
              }}
              className="flex min-w-[110px] flex-1 flex-col rounded-xl border p-3 text-left transition hover:bg-slate-50 sm:p-4"
              style={{
                borderColor: active ? color : "#E5E8EE",
                backgroundColor: active ? color + "0A" : undefined,
              }}
            >
              <span className="flex min-h-10 items-center gap-2 text-[13px] font-medium sm:min-h-6">
                <Icon size={16} color={color} />
                {label}
              </span>
              <span className="my-1 text-3xl font-semibold tabular-nums">
                {value.current.toLocaleString("en-IN")}
              </span>
              <span className="flex flex-wrap gap-1 text-xs text-[#59677C]">
                <strong
                  className={value.change > 0 ? "text-[#147060]" : value.change < 0 ? "text-[#A44123]" : ""}
                >
                  {comparison(value)}
                </strong>
                {value.change !== 0 && " · was " + value.previous}
              </span>
            </button>
          );
        })}
      </div>
      <p className={"mt-4 " + muted}>{metric.description}</p>
      {peak > 0 ? (
        <div className="mt-4">
          <div className="flex items-center justify-between text-xs text-[#59677C]">
            <span>Daily activity</span>
            <strong aria-live="polite" style={{ color: metric.color }}>
              {day === null ? "Peak · " : ""}
              {date(index)} · {daily[index]}
            </strong>
          </div>
          <div className="mt-3 flex h-28 items-end border-y border-dashed border-[#DCE1E9] bg-[linear-gradient(transparent_49%,#EFF1F5_50%,transparent_51%)]">
            {daily.map((count, i) => (
              <button
                key={i}
                type="button"
                aria-label={date(i) + ", " + count}
                aria-pressed={index === i}
                title={date(i) + " · " + count}
                onClick={() => setDay(i === day ? null : i)}
                className="flex h-full flex-1 items-end justify-center px-px hover:bg-slate-100"
              >
                <span
                  className="w-4/5 max-w-11 rounded-t-[4px]"
                  style={{
                    height: (count / peak) * 100 + "%",
                    backgroundColor: metric.color,
                    opacity: index === i ? 1 : 0.45,
                  }}
                />
              </button>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-xs text-[#59677C]">
            {[0, Math.floor(daily.length / 2), daily.length - 1].map((i) => (
              <span key={i}>{date(i)}</span>
            ))}
          </div>
        </div>
      ) : (
        data[metric.key]?.current === 0 && (
          <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm">
            No {metric.label.toLowerCase()} recorded in this period.
          </p>
        )
      )}
      {summary && (
        <div className="mt-4 flex items-start gap-3 rounded-xl bg-[#F5F3FC] p-4 text-sm leading-6 text-[#392E6D]">
          <Sparkles size={17} className="mt-1 shrink-0" />
          {summary}
        </div>
      )}
    </section>
  );
}

const section: Record<string, string> = {
  key_skills: "employment",
  company_name: "employment",
  work_status: "employment",
  institution: "education",
  highest_qualification: "education",
  headline: "headline",
  current_city: "basic",
  full_name: "basic",
};

function Strength({ value }: { value: NonNullable<ProfileInsights["strength"]> }) {
  const [expanded, toggle] = useState(false);
  const steps = [...value.next_steps].sort((a, b) => (b.gain ?? 0) - (a.gain ?? 0));
  return (
    <section className={card}>
      <Heading>Profile completeness</Heading>
      <div className="my-4 flex items-center gap-4">
        <div
          role="progressbar"
          aria-label="Profile completeness"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={value.score}
          className="grid size-20 shrink-0 place-items-center rounded-full"
          style={{ background: "conic-gradient(#604BB5 " + value.score + "%, #EEEAF9 0)" }}
        >
          <span className="grid size-[66px] place-items-center rounded-full bg-white text-xl font-semibold">
            {value.score}%
          </span>
        </div>
        <p className={muted}>
          {value.score === 100
            ? "All measured details are complete."
            : "Based on the details in your profile."}{" "}
          Separate from your Bharatpath Score.
        </p>
      </div>
      {steps.length > 0 && (
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#59677C]">
          {steps.every((step) => step.optional) ? "Optional updates" : "Suggested updates"}
        </h3>
      )}
      {steps.slice(0, expanded ? undefined : 3).map((step) => (
        <Link
          key={step.key}
          href={
            step.key === "resume"
              ? "/student/profile/resume"
              : "/student/profile" + (section[step.key] ? "#profile-" + section[step.key] : "")
          }
          className="group mt-3 block border-t border-[#E9E6EF] pt-3"
        >
          <span className="flex items-center justify-between gap-2 text-sm font-semibold text-[#5945A7] group-hover:underline">
            {step.label}
            <ArrowUpRight size={16} className="shrink-0" />
          </span>
          <p className={"my-1 " + muted}>{step.benefit}</p>
          {step.optional ? (
            <span className={muted}>Optional</span>
          ) : (
            !!step.gain && (
              <span className="text-xs font-semibold text-[#147060]">+{step.gain} percentage points</span>
            )
          )}
        </Link>
      ))}
      {steps.length > 3 && (
        <button type="button" className={link} aria-expanded={expanded} onClick={() => toggle(!expanded)}>
          {expanded ? "Show fewer" : "Show all " + steps.length + " updates"}
        </button>
      )}
    </section>
  );
}

function Details({ data }: { data: ProfileInsights }) {
  const actions = visibleActions(data);
  const [all, setAll] = useState(false);
  return (
    <>
      {!!data.search?.current && (
        <section className={card}>
          <Heading>Top search matches</Heading>
          <p className={muted}>
            Skills and locations linked to your appearances. A search can match several terms.
          </p>
          {data.keywords?.length ? (
            data.keywords.map((item) => (
              <div key={item.keyword} className="mt-4">
                <div className="mb-1.5 flex justify-between gap-3 text-sm font-medium">
                  <span>{item.keyword}</span>
                  <span>{item.count}</span>
                </div>
                <div className="h-1.5 rounded-full bg-[#EEEAF9]">
                  <div
                    className="h-full rounded-full bg-[#7762CB]"
                    style={{ width: (item.count / Math.max(1, data.search!.current)) * 100 + "%" }}
                  />
                </div>
              </div>
            ))
          ) : (
            <p className="mt-4 text-sm">
              No matching terms recorded. Searches without a skill or location filter can still count as
              appearances.
            </p>
          )}
        </section>
      )}
      {actions.length > 0 && (
        <section className={card}>
          <Heading>What recruiters did</Heading>
          <div className="mt-3 divide-y divide-slate-100">
            <div className={"flex justify-between pb-2 " + muted}>
              <span>Activity</span>
              <span>Previous → Current</span>
            </div>
            {actions.map((a) => (
              <div key={a.action} className="flex justify-between gap-3 py-2 text-sm">
                <span>{insightLabels[a.action]}</span>
                <span className="whitespace-nowrap tabular-nums">
                  <span className={muted}>{a.previous} → </span>
                  <strong>{a.current}</strong>
                </span>
              </div>
            ))}
          </div>
          {actions.some((a) => a.action.endsWith("_OPENED")) && (
            <p className={muted}>Opening a contact link does not confirm that a call or email took place.</p>
          )}
        </section>
      )}
      {!!data.companies?.length && (
        <section className={card}>
          <Heading>Companies taking action</Heading>
          <ul className="mt-2 divide-y divide-slate-100">
            {data.companies.slice(0, all ? undefined : 4).map((c, i) => (
              <li key={i} className="flex items-center gap-3 py-3">
                <Building2 size={20} className="shrink-0 text-[#604BB5]" />
                <div className="flex-1 text-sm font-semibold">
                  {c.name}
                  <p className={muted + " font-normal"}>{[c.industry, c.city].filter(Boolean).join(" · ")}</p>
                </div>
                <span className="rounded-lg bg-[#F2EFFB] px-2 py-1 text-xs font-semibold text-[#5743A5]">
                  {c.actions} {c.actions === 1 ? "action" : "actions"}
                </span>
              </li>
            ))}
          </ul>
          {data.companies.length > 4 && (
            <button type="button" className={link} aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? "Show fewer" : "Show more companies"}
            </button>
          )}
          {data.companies_truncated && <p className={muted}>Limited to the 20 most active companies.</p>}
        </section>
      )}
    </>
  );
}

function Applications({ value }: { value: NonNullable<ProfileInsights["applications"]> }) {
  const [load, state] = useLazyInsightApplicationsQuery();
  const [extra, append] = useState<InsightApplication[]>([]);
  const [next, setNext] = useState(value.next_offset);
  async function more() {
    if (next === null) return;
    const { data } = await load(next);
    if (data) {
      append((old) => [...old, ...data.items]);
      setNext(data.next_offset);
    }
  }
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading>Application history</Heading>
        <Link className={link} href="/student/board">
          Open board <ArrowUpRight size={16} />
        </Link>
      </div>
      <p className={muted}>
        {value.items.length
          ? "All dates · Expand an application to see its timeline."
          : "Your application timeline starts when you apply for a job."}
      </p>
      {[...value.items, ...extra].map((app) => (
        <details key={app.id} className="group mt-3 border-t border-[#E9E6EF] pt-3">
          <summary className="flex cursor-pointer items-center gap-3 text-sm">
            <ChevronRight className="shrink-0 group-open:rotate-90" size={16} />
            <span className="flex-1 font-semibold">
              {app.title}
              <span className={"block font-normal " + muted}>{app.company}</span>
            </span>
            <span className="rounded-full bg-[#F1EFFA] px-3 py-1 text-xs font-semibold text-[#5945A7]">
              {insightLabels[app.current_stage] || app.current_stage}
            </span>
          </summary>
          <ol className="ml-2 mt-4 space-y-3 border-l-2 border-[#DAD2F6] pl-5">
            {app.timeline.map((event, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 text-sm">
                {insightLabels[event.stage] || event.stage}
                <time className={muted}>{indiaDate(event.at, true)} IST</time>
              </li>
            ))}
          </ol>
          <Link className={"ml-7 " + link} href={"/student/board/" + app.id}>
            View application <ArrowUpRight size={15} />
          </Link>
        </details>
      ))}
      {!value.items.length && (
        <p className="mt-4 text-sm">
          No applications yet.{" "}
          <Link className={link} href="/student/jobs">
            Browse jobs
          </Link>
        </p>
      )}
      {state.isError && <p role="alert">Could not load the next page. Try again.</p>}
      {next != null && (
        <button type="button" disabled={state.isFetching} className={link} onClick={more}>
          {state.isFetching ? "Loading…" : "Load more applications"}
        </button>
      )}
    </section>
  );
}

export function ProfileInsightsPage() {
  const [days, setDays] = useState<7 | 30>(30);
  const query = useProfileInsightsQuery(days, { refetchOnMountOrArgChange: true });
  const data = query.currentData;
  const both = data?.strength && (data.search || data.views || data.actions);
  return (
    <StudentPage>
      <main className="mx-auto max-w-6xl space-y-5 pb-10 text-[#101E35] [overflow-wrap:anywhere]">
        <BackLink href="/student/profile" tone="student">
          Back to profile
        </BackLink>
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-semibold tracking-tight">Profile Insights</h1>
            {data?.enabled && (
              <p className={muted}>
                {indiaDate(data.period_start)} – {indiaDate(data.period_end)} ·{" "}
                {data.aggregated_at
                  ? "Updated " + indiaDate(data.aggregated_at, true) + " IST"
                  : "Activity summary pending"}
              </p>
            )}
          </div>
          <div className="flex gap-1 rounded-xl border border-[#E5DFEE] bg-white p-1">
            {([7, 30] as const).map((period) => (
              <button
                type="button"
                key={period}
                aria-pressed={period === days}
                onClick={() => setDays(period)}
                className={
                  "min-h-10 rounded-lg px-4 text-sm font-semibold " +
                  (days === period ? "bg-[#604BB5] text-white" : "text-[#59677C] hover:bg-slate-50")
                }
              >
                Last {period} days
              </button>
            ))}
          </div>
        </header>
        {query.isFetching && !data && (
          <div
            role="status"
            aria-label="Loading insights"
            className="h-72 animate-pulse rounded-2xl bg-[#EFECF7]"
          />
        )}
        {query.isError && (
          <div className={card} role="alert">
            {getApiErrorMessage(query.error, "Insights could not be loaded.")}{" "}
            <button type="button" className={link} onClick={() => void query.refetch()}>
              Retry
            </button>
          </div>
        )}
        {data && !data.enabled && (
          <p className={card}>Profile Insights isn’t available for your account yet.</p>
        )}
        {data?.enabled && (
          <>
            <div className={"grid items-start gap-5 " + (both ? "xl:grid-cols-[minmax(0,1fr)_340px]" : "")}>
              <Activity key={days} data={data} />
              {data.strength && <Strength value={data.strength} />}
            </div>
            {(!!data.search?.current || !!visibleActions(data).length || !!data.companies?.length) && (
              <div className="grid items-start gap-5 grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))]">
                <Details key={days} data={data} />
              </div>
            )}
            {data.applications && (
              <Applications key={data.applications.items[0]?.id} value={data.applications} />
            )}
            {data.coverage_note && <p className={muted}>{data.coverage_note}</p>}
          </>
        )}
      </main>
    </StudentPage>
  );
}
