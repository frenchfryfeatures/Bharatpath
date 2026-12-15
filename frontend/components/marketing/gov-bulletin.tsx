"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, CalendarClock, Landmark, Search, X } from "lucide-react";

import { BulletinDropdown } from "@/components/marketing/bulletin-dropdown";
import { Chip } from "@/components/marketing/ui";
import type { GovBulletinData, GovNotice } from "@/content/gov";

import styles from "./gov-bulletin.module.css";

const PAGE_SIZE = 12;
const SORT_OPTIONS = [
  { value: "deadline", label: "Closing soon" },
  { value: "newest", label: "Newest first" },
];

const dateLabel = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const indiaDay = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Kolkata" });
const isPast = (deadline: string, today: number) => Date.parse(deadline) < today;

function noticeOrder(notice: GovNotice, today: number) {
  if (!notice.lastDate) return Number.MAX_SAFE_INTEGER - 1;
  return isPast(notice.lastDate, today) ? Number.MAX_SAFE_INTEGER : Date.parse(notice.lastDate);
}

function filterOptions(values: string[], allLabel: string) {
  return [
    { value: "", label: allLabel },
    ...Array.from(new Set(values)).sort().map((value) => ({ value, label: value })),
  ];
}

function NoticeCard({ notice, today }: { notice: GovNotice; today: number }) {
  const last = notice.lastDate && dateLabel.format(new Date(notice.lastDate));
  const closed = Boolean(notice.lastDate && isPast(notice.lastDate, today));
  return (
    <li className="min-w-0">
      <a href={notice.link} target="_blank" rel="noopener noreferrer nofollow"
        className="flex h-full flex-col rounded-[20px] border border-line bg-paper p-5 shadow-card transition-shadow hover:border-lilac-line hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-gold-soft text-gold-ink">
            <Landmark className="size-4" aria-hidden="true" />
          </span>
          <div className="flex min-h-9 flex-wrap items-center gap-1.5">
            <Chip tone="lavender">{notice.category}</Chip>
            <Chip tone="sand">{notice.state}</Chip>
          </div>
        </div>
        <h3 className="mt-3 wrap-break-word text-[17px] font-bold leading-snug tracking-[-0.01em] text-ink">{notice.title}</h3>
        <div className="mb-4 mt-1.5 flex flex-1 flex-wrap content-start gap-x-3 gap-y-1 text-sm text-muted">
          <span className="basis-full">{notice.sourceName}</span>
          {notice.vacancies != null && <span>{notice.vacancies.toLocaleString("en-IN")} {notice.vacancies === 1 ? "vacancy" : "vacancies"}</span>}
          {notice.publishedAt && <span>Published {dateLabel.format(new Date(notice.publishedAt))}</span>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3 text-sm">
          <span className={`inline-flex items-center gap-1.5 ${last && !closed ? "font-semibold text-gold-ink" : "text-muted"}`}>
            <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
            {last ? `${closed ? "Deadline passed" : "Deadline"} · ${last}` : "Check deadline at source"}
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-purple">
            {notice.sourcePage ? "Official source" : "Official notice"} <ArrowUpRight className="size-4" aria-hidden="true" />
            <span className="sr-only"> (opens the official website)</span>
          </span>
        </div>
      </a>
    </li>
  );
}

function NoticeResults({ results, today }: { results: GovNotice[]; today: number }) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  if (!results.length) {
    return <p className="mt-4 rounded-[20px] border border-line bg-paper p-8 text-center text-muted">No notices match these filters.</p>;
  }

  const visible = results.slice(0, limit);
  return (
    <>
      <ul className="mt-4 grid gap-4 lg:auto-rows-fr lg:grid-cols-2">
        {visible.map((notice) => <NoticeCard key={notice.id} notice={notice} today={today} />)}
      </ul>
      {results.length > PAGE_SIZE && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm">
          <p className="text-muted" aria-live="polite">Showing {visible.length} of {results.length}</p>
          {visible.length < results.length && (
            <button type="button" onClick={() => setLimit(limit + PAGE_SIZE)}
              className="min-h-11 rounded-xl border border-line bg-paper px-4 font-semibold text-purple hover:border-purple focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple">
              Show more notices
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function GovBulletin({ data, renderedAt }: { data: GovBulletinData; renderedAt: string }) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [state, setState] = useState("");
  const [source, setSource] = useState("");
  const [sort, setSort] = useState("deadline");
  const today = Date.parse(`${indiaDay.format(new Date(renderedAt))}T00:00:00+05:30`);

  const categories = useMemo(() => filterOptions(data.notices.map((n) => n.category), "All categories"), [data]);
  const states = useMemo(() => filterOptions(data.notices.map((n) => n.state), "All locations"), [data]);
  const sources = useMemo(() => [
    { value: "", label: "All sources" },
    ...data.sources.filter((s) => s.count > 0)
      .map((s) => ({ value: s.id, label: s.name }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ], [data]);

  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return data.notices.filter(
      (n) =>
        words.every((w) => `${n.title} ${n.sourceName}`.toLowerCase().includes(w)) &&
        (!category || n.category === category) &&
        (!state || n.state === state) &&
        (!source || n.sourceId === source),
    ).sort((a, b) => (
      (sort === "deadline" ? noticeOrder(a, today) - noticeOrder(b, today) : 0)
      || (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "")
    ));
  }, [data, q, category, state, source, sort, today]);

  if (!data.notices.length) {
    return (
      <div className="rounded-[28px] border border-line bg-paper p-8 text-center shadow-card sm:p-14">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-gold-soft text-gold-ink">
          <Landmark className="size-6" aria-hidden="true" />
        </span>
        <p className="mt-5 text-[22px] font-bold tracking-[-0.02em]">No recruitment notices in this update</p>
        {data.sources.length > 0 && <p className="mx-auto mt-2 max-w-[52ch] text-base text-muted">Browse the official recruitment websites below for the latest advertisements.</p>}
      </div>
    );
  }

  const filtered = Boolean(q || category || state || source);
  return (
    <section aria-label="Recruitment notices">
      <div className="grid gap-2 rounded-[20px] border border-line bg-paper p-3 shadow-card sm:grid-cols-3 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
        <label className={`${styles.search} flex h-12 min-w-0 items-center gap-2 rounded-xl border border-line px-3 sm:col-span-3 lg:col-span-1`}>
          <Search className="size-4 shrink-0 text-purple" aria-hidden="true" />
          <span className="sr-only">Search notices</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Post, department or board"
            className="min-w-0 flex-1 bg-transparent text-base" />
        </label>
        <BulletinDropdown label="Category" value={category} options={categories} onChange={setCategory} />
        <BulletinDropdown label="Location" value={state} options={states} onChange={setState} />
        <BulletinDropdown label="Source" value={source} options={sources} onChange={setSource} />
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted" aria-live="polite">
          <span className="font-semibold text-ink">{results.length}</span> {results.length === 1 ? "notice" : "notices"}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {filtered && (
            <button type="button" onClick={() => { setQ(""); setCategory(""); setState(""); setSource(""); }}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
              <X className="size-4" aria-hidden="true" /> Clear filters
            </button>
          )}
          <div className="w-40"><BulletinDropdown label="Sort notices" value={sort} options={SORT_OPTIONS} onChange={setSort} /></div>
        </div>
      </div>
      <NoticeResults key={JSON.stringify([q, category, state, source, sort])} results={results} today={today} />
    </section>
  );
}
