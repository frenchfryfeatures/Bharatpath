"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Check,
  Copy,
  History,
  MessageSquareText,
  RefreshCw,
  Send,
} from "lucide-react";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import { Help, btn, primary, field, panel as card } from "./communication-controls";
import { getApiErrorCode, getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { baseApi } from "@/store/api/base-api";
import { useMayAct } from "./shared/use-staff";

const path = "/admin/notification-automations";
const languages: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  bn: "Bengali",
  mr: "Marathi",
  pa: "Punjabi",
  gu: "Gujarati",
  ta: "Tamil",
  te: "Telugu",
  kn: "Kannada",
};
const triggers: Record<string, string> = {
  fresh: "New job matching a preferred role",
  alternative: "Missed deadline and a new match",
  saved: "Saved job",
  closing: "Saved job closing soon",
  continueCourse: "Course in progress",
  lastLesson: "One lesson left",
  resumeMock: "Mock interview in progress",
  tryMock: "Interview practice due",
  buildProfile: "Missing resume",
  returnJobs: "Returning after inactivity",
  streak: "Active streak at risk",
  weekly: "Weekly review",
  applications: "Application prompt",
  discover: "Job discovery",
  skills: "Course discovery",
  career: "Profile tips",
  prepare: "Interview tips",
};
type Rule = {
  trigger: string;
  days: number[];
  windows: number[];
  ttl: number;
  priority: number;
  cooldown: number;
  copies: Record<string, { title: string; body: string }>;
};
type Summary = {
  code: string;
  trigger: string;
  title: string;
  body: string;
  revision: number;
  paused: boolean;
  editing: boolean;
  approved: boolean;
  accepted: number;
  taps: number;
  converted: number;
};
type Catalogue = { items: Summary[]; destinations: Record<string, string>; enabled: boolean };
type Detail = {
  code: string;
  version: number;
  revision: number;
  paused: boolean;
  live: Rule | null;
  draft: Rule | null;
  mine: boolean;
  author: string | null;
  reviewer: string | null;
  versions: { revision: number; config: Rule; published_at: string; publisher: string | null }[];
};
const api = baseApi.injectEndpoints({
  endpoints: (b) => ({
    automationList: b.query<Catalogue, void>({ query: () => path, keepUnusedDataFor: 0 }),
    automationDetail: b.query<Detail, string>({
      query: (code) => ({ url: path, params: { code } }),
      keepUnusedDataFor: 0,
    }),
    changeAutomation: b.mutation<
      { version: number },
      { route: string; body: Record<string, unknown> }
    >({
      query: ({ route, body }) => ({ url: path + "/" + route, method: "POST", body }),
    }),
  }),
});
const input = field + " mt-1.5";
const limits = [
  {
    key: "priority",
    label: "Priority",
    min: 1,
    max: 100,
    unit: "rank",
    hint: "Higher numbers give this message more weight when several messages qualify for the same trigger.",
  },
  {
    key: "cooldown",
    label: "Wait before repeating",
    min: 1,
    max: 30,
    unit: "days",
    hint: "Minimum time before the same student can receive this template again.",
  },
  {
    key: "ttl",
    label: "Delivery deadline",
    min: 5,
    max: 55,
    unit: "min",
    hint: "How long the system can try to deliver this notification after the sending window starts.",
  },
] as const;
const panel = card + " space-y-4";
const states = [
  {
    label: "All templates",
    color: "text-blue-700 bg-blue-50",
    matches: () => true,
  },
  {
    label: "Live",
    color: "text-emerald-800 bg-emerald-50",
    matches: (r: Summary) => !!r.revision && !r.paused,
  },
  {
    label: "Awaiting review",
    color: "text-amber-800 bg-amber-50",
    matches: (r: Summary) => r.editing && !r.approved,
  },
  {
    label: "Approved",
    color: "text-sky-800 bg-sky-50",
    matches: (r: Summary) => r.approved,
  },
  {
    label: "Paused",
    color: "text-zinc-700 bg-zinc-100",
    matches: (r: Summary) => r.paused,
  },
];
const activity = ["Accepted", "Taps", "Converted"];
const columns =
  "lg:grid lg:grid-cols-[minmax(0,1fr)_9rem_repeat(3,6rem)_1.25rem] lg:items-center lg:gap-3";

export function AutomationLibrary({ navigation }: { navigation: ReactNode }) {
  const list = api.useAutomationListQuery();
  const [selected, select] = useState("");
  const detail = api.useAutomationDetailQuery(selected, { skip: !selected });
  const [q, search] = useState("");
  const [state, filter] = useState(states[0]);
  const [trigger, choose] = useState("");
  const [page, turn] = useState(0);
  const [notice, notify] = useState("");
  const [reloading, reload] = useState(false);
  const data = list.currentData;
  const items = data?.items ?? [];
  const hasFilters = Boolean(q || trigger || state !== states[0]);
  function resetFilters() {
    search("");
    choose("");
    filter(states[0]);
    turn(0);
  }
  const rows = items.filter(
    (r) =>
      state.matches(r) &&
      (!trigger || r.trigger === trigger) &&
      [r.code, r.title, r.body, triggers[r.trigger]]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const index = Math.min(page, Math.max(0, Math.ceil(rows.length / 12) - 1));
  function open(code: string) {
    select(code);
    notify("");
  }
  return (
    <main className="w-full min-w-0 space-y-5 pb-16 text-sm text-[#18181b]">
      {!selected && navigation}
      {notice && (
        <p role="status" className="rounded-lg bg-emerald-50 p-3">
          {notice}
        </p>
      )}
      {givesWay(list) || (selected && givesWay(detail)) ? (
        <div role="alert">
          Unable to load templates.{" "}
          <button
            className={btn}
            onClick={() => {
              open("");
              void list.refetch();
            }}
          >
            Reload library
          </button>
        </div>
      ) : !data ? (
        <p>Loading templates…</p>
      ) : selected ? (
        detail.currentData && !reloading ? (
          <AutomationEditor
            key={selected + ":" + detail.currentData.version}
            item={detail.currentData}
            destinations={data.destinations}
            back={() => open("")}
            done={async (message, code) => {
              notify(message);
              void list.refetch();
              if (code !== selected) return select(code);
              // What is on screen is the copy before this save.
              reload(true);
              await detail.refetch();
              reload(false);
            }}
          />
        ) : (
          <p>Loading template…</p>
        )
      ) : (
        <>
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="flex items-center gap-1 text-base font-medium tracking-tight">
                Automation templates
                <Help label="automated notifications">
                  Open a template to edit the message or change when it runs. A live template can
                  also have a draft under review. Marketing targets two pushes per eligible day.
                  Extra windows depend on consent, activity and available content.
                </Help>
              </h1>
              <button
                className={btn + " max-sm:px-3"}
                disabled={list.isFetching}
                onClick={() => void list.refetch()}
              >
                <RefreshCw
                  size={15}
                  className={list.isFetching ? "motion-safe:animate-spin" : ""}
                  aria-hidden
                />{" "}
                <span className="max-sm:sr-only">Refresh</span>
              </button>
            </div>
            {!data.enabled && (
              <p className="rounded-lg bg-amber-50 p-3">
                Marketing is disabled in this environment. Streak reminders still go to students who
                agreed to job suggestions, reminders and offers.
              </p>
            )}
            <div
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5"
              role="group"
              aria-label="Filter by status"
            >
              {states.map((option, i) => {
                const active = state === option;
                return (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      filter(option);
                      turn(0);
                    }}
                    className={
                      "flex min-w-0 flex-col items-start justify-between gap-2 rounded-2xl border bg-white p-4 text-left transition-colors sm:p-5 " +
                      (i === 0 ? "col-span-2 sm:col-span-1 " : "") +
                      (active
                        ? "border-blue-600 ring-1 ring-blue-600"
                        : "border-[#e7e7ea] hover:border-blue-300")
                    }
                  >
                    <span className={active ? "text-[13px] font-semibold text-blue-700" : "text-[13px] text-[#52525b]"}>{option.label}</span>
                    <span className="text-[28px] font-medium leading-9 tracking-tight text-[#18181b] tabular-nums">
                      {(i ? items.filter(option.matches).length : items.length).toLocaleString("en-IN")}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className={card + " grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(14rem,32%)]"}>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  size={17}
                  aria-hidden
                />
                <input
                  aria-label="Search templates"
                  className={field + " pl-10 pr-10"}
                  value={q}
                  placeholder="Search templates or triggers"
                  onChange={(e) => {
                    search(e.target.value);
                    turn(0);
                  }}
                />
                {q && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      search("");
                      turn(0);
                    }}
                    className="absolute inset-y-0 right-0 grid w-10 place-items-center text-[#71717a] hover:text-blue-700"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <SelectDropdown
                ariaLabel="Trigger"
                value={trigger}
                onChange={(value) => {
                  choose(value);
                  turn(0);
                }}
                options={[
                  { value: "", label: "All triggers" },
                  ...Object.entries(triggers).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
          </section>
          <section className={card + " !p-0"}>
            <div className="flex flex-wrap items-center justify-between gap-2 p-4 sm:px-5">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-semibold" aria-live="polite">
                  {rows.length + (rows.length === 1 ? " template" : " templates")}
                </h2>
                {hasFilters && (
                  <button
                    className="text-[13px] font-medium text-blue-700 hover:underline"
                    onClick={resetFilters}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1 text-xs font-medium text-[#52525b]">
                Activity · Last 28 days
                <Help label="template activity">
                  Select a row to open the template. Counts cover every revision. Accepted means the
                  push provider accepted the notification. Taps count interactions. Converted counts
                  notifications that led to a qualifying action. A missing tap does not tell you
                  whether someone saw the notification.
                </Help>
              </div>
            </div>
            <div
              className={
                columns +
                " hidden border-y border-[#e7e7ea] bg-zinc-50 px-5 py-3 text-xs font-semibold text-[#52525b]"
              }
              aria-hidden
            >
              <span>Notification</span>
              <span>Status</span>
              {activity.map((label) => (
                <span key={label} className="text-right">
                  {label}
                </span>
              ))}
            </div>
            {!rows.length && (
              <div className="space-y-3 px-4 py-12 text-center">
                <Search className="mx-auto text-slate-400" size={24} aria-hidden />
                <p className="font-medium">
                  {hasFilters ? "No matching templates" : "No templates yet"}
                </p>
                {hasFilters && (
                  <button className={btn} onClick={resetFilters}>
                    Show all templates
                  </button>
                )}
              </div>
            )}
            <ul className="divide-y divide-slate-200">
              {rows.slice(index * 12, index * 12 + 12).map((r) => (
                <li
                  key={r.code}
                  className={
                    columns +
                    " group relative grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-4 py-4 transition-colors hover:bg-blue-50/50 focus-within:bg-blue-50 sm:px-5"
                  }
                >
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="font-semibold text-slate-900 group-hover:text-blue-700">
                        {r.title}
                      </h3>
                      <button
                        type="button"
                        aria-label={r.code}
                        aria-describedby={"copy-" + r.code}
                        onClick={() => open(r.code)}
                        className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-medium text-[#52525b] after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-blue-600"
                      >
                        {r.code}
                      </button>
                    </div>
                    <p id={"copy-" + r.code} className="mt-1 text-[13px] leading-5 text-[#52525b]">
                      {r.body}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 lg:items-start">
                    {states
                      .slice(1)
                      .filter((option) => option.matches(r))
                      .map(({ label, color }) => (
                        <span
                          key={label}
                          className={
                            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold " +
                            color
                          }
                        >
                          <span className="size-1.5 rounded-full bg-current" />
                          {label}
                        </span>
                      ))}
                  </div>
                  <dl className="col-span-2 grid grid-cols-3 rounded-lg bg-zinc-50 py-2 text-center lg:contents">
                    {[r.accepted, r.taps, r.converted].map((value, i) => (
                      <div key={activity[i]} className="lg:text-right">
                        <dt className="text-xs text-[#71717a] lg:sr-only">{activity[i]}</dt>
                        <dd className="font-medium tabular-nums text-[#52525b]">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <ChevronRight
                    className="hidden text-slate-400 group-hover:text-blue-700 lg:block"
                    size={17}
                    aria-hidden
                  />
                </li>
              ))}
            </ul>
            {rows.length > 12 && (
              <div className="flex items-center justify-between gap-1 border-t border-[#e7e7ea] p-3 text-xs tabular-nums sm:p-4">
                <button
                  className={btn + " max-sm:px-2"}
                  disabled={!index}
                  onClick={() => turn(index - 1)}
                >
                  <ChevronLeft size={15} aria-hidden /> Previous
                </button>
                <span>
                  {rows.length ? index * 12 + 1 : 0}–{Math.min(index * 12 + 12, rows.length)} of{" "}
                  {rows.length}
                </span>
                <button
                  className={btn}
                  disabled={(index + 1) * 12 >= rows.length}
                  onClick={() => turn(index + 1)}
                >
                  Next <ChevronRight size={15} aria-hidden />
                </button>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function RuleSummary({ rule, lang }: { rule: Rule; lang: string }) {
  return (
    <div className="space-y-1">
      <p className="font-semibold">{rule.copies[lang].title}</p>
      <p>{rule.copies[lang].body}</p>
      <p className="text-xs text-[#52525b]">
        {triggers[rule.trigger]} · {rule.days.map((i) => week[i]).join(", ")} ·{" "}
        {rule.windows.map((i) => slots[i]).join(", ")} · priority {rule.priority} · {rule.cooldown}d
        cooldown · {rule.ttl}m lifetime
      </p>
    </div>
  );
}
const week = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const slots = ["11:00", "17:00", "14:00", "19:00", "21:00", "23:00"];

export function AutomationEditor({
  item,
  destinations,
  back,
  done,
}: {
  item: Detail;
  destinations: Record<string, string>;
  back: () => void;
  done: (message: string, code: string) => void;
}) {
  const compose = useMayAct("communications.compose"),
    review = useMayAct("communications.approve"),
    send = useMayAct("communications.send");
  const original = (item.draft ?? item.live)!;
  const [rule, set] = useState(original);
  const [lang, language] = useState("en");
  const [clone, duplicate] = useState(false);
  const [newCode, name] = useState("");
  const [target, test] = useState("");
  const [message, notify] = useState("");
  const [change, request] = api.useChangeAutomationMutation();
  const busy = request.isLoading;
  const dirty = original !== rule || clone;
  const canEdit = compose && (clone || !item.draft || item.mine);
  const streak = rule.trigger === "streak";
  const current = rule.copies[lang];
  const preview = (text: string) =>
    text.replaceAll("{role}", "Sample role").replaceAll("{company}", "Sample company");
  const code = clone ? newCode.trim() : item.code;
  function edit(key: "title" | "body", value: string) {
    set({ ...rule, copies: { ...rule.copies, [lang]: { ...current, [key]: value } } });
  }
  function toggle(key: "days" | "windows", i: number) {
    set({
      ...rule,
      [key]: rule[key].includes(i) ? rule[key].filter((v) => v !== i) : [...rule[key], i],
    });
  }
  const invalid = Object.entries(rule.copies).find(([, m]) =>
    [m.title, m.body].some((value, i) => {
      const sample =
        destinations[rule.trigger] === "JOB"
          ? value.replaceAll("{role}", "R".repeat(36)).replaceAll("{company}", "C".repeat(36))
          : value;
      return (
        sample.trim().length < (i ? 5 : 3) ||
        sample.length > (i ? 160 : 60) ||
        /[{}@]|:\/\/|www\./i.test(sample)
      );
    }),
  );
  const problem =
    !/^[a-z][a-z0-9-]{2,63}$/.test(code) || (clone && code === item.code)
      ? "Use a new code of 3–64 lowercase characters, starting with a letter. Digits and hyphens are allowed."
      : invalid
        ? "Check " + languages[invalid[0]] + " for length, placeholders and links."
        : !rule.days.length || !rule.windows.length
          ? "Choose at least one day and one window."
          : limits.some(
                ({ key, min, max }) =>
                  !Number.isInteger(rule[key]) || rule[key] < min || rule[key] > max,
              )
            ? "Enter a whole number within each highlighted range."
            : "";
  const nextStep = dirty
    ? clone
      ? "Save a new draft to request approval."
      : "Save your changes for a separate review."
    : item.draft
      ? item.reviewer
        ? send
          ? "Publish the approved draft."
          : "Waiting for a publisher."
        : item.mine
          ? "Waiting for another reviewer."
          : review
            ? "Check the message and schedule, then approve or reject the draft."
            : "Waiting for review."
      : canEdit
        ? "Edit the message or schedule to create a draft."
        : "You have view access to this template.";
  const destination = destinations[rule.trigger];
  async function run(action: string) {
    const route = ["approve", "reject"].includes(action)
      ? "review"
      : ["publish", "pause", "resume"].includes(action)
        ? "release"
        : "edit";
    if (
      ["publish", "pause", "resume", "discard", "reject", "test"].includes(action) &&
      !window.confirm(
        action.toUpperCase() +
          " · " +
          code +
          "? " +
          (action === "test"
            ? "Queue this language for one internal account."
            : action === "discard" || action === "reject"
              ? "This removes the draft."
              : "This changes scheduled pushes. Submitted pushes cannot be recalled."),
      )
    )
      return;
    notify("");
    try {
      await change({
        route,
        body: {
          code,
          version: clone ? 0 : item.version,
          action,
          ...(action === "save"
            ? { config: rule }
            : action === "test"
              ? { target: { user_id: target.trim(), locale: lang } }
              : {}),
        },
      }).unwrap();
      if (action === "test") {
        notify("Test queued for the internal account.");
        return;
      }
      done(
        (
          {
            save: "Draft saved for independent review.",
            publish: "Revision published.",
            reject: "Draft rejected.",
            approve: "Approved for publication.",
            discard: "Draft discarded.",
            pause: "Automation paused.",
            resume: "Automation resumed.",
          } as Record<string, string>
        )[action],
        !item.live && ["discard", "reject"].includes(action) ? "" : code,
      );
    } catch (e) {
      const refused = getApiErrorCode(e);
      notify(
        clone && refused === "refresh_template"
          ? "This code is in use. Choose a different code."
          : refused
            ? getApiErrorMessage(e)
            : "Unable to update. Check permissions, translations, lengths and placeholders.",
      );
    }
  }
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <button
            className={btn}
            disabled={busy}
            onClick={() => {
              if (!dirty || window.confirm("Discard unsaved edits?")) back();
            }}
          >
            <ArrowLeft size={16} aria-hidden /> All templates
          </button>
          <h1 className="break-all text-xl font-semibold">{item.code}</h1>
          {item.live && (
            <span
              className={
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold " +
                (item.paused ? "bg-amber-100 text-amber-900" : "bg-emerald-50 text-emerald-800")
              }
            >
              <span className="size-1.5 rounded-full bg-current" />
              {item.paused ? "Paused" : "Live"} · revision {item.revision}
            </span>
          )}
          {(clone || item.draft || !item.live) && (
            <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">
              {clone
                ? "New copy"
                : item.reviewer
                  ? "Approved draft"
                  : item.draft
                    ? "Draft"
                    : "Unpublished"}
            </span>
          )}
        </div>
        {compose && (
          <button
            className={btn}
            disabled={busy}
            onClick={() => {
              if (clone) set(original);
              duplicate(!clone);
              notify("");
            }}
          >
            <Copy size={15} aria-hidden /> {clone ? "Cancel duplicate" : "Duplicate template"}
          </button>
        )}
      </header>
      {clone && (
        <label className={card + " block font-medium"}>
          New template code
          <input
            className={input}
            value={newCode}
            onChange={(e) => name(e.target.value)}
            placeholder="student-tips-01"
          />
        </label>
      )}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <section className={panel}>
          <h2 className="flex items-center gap-1 text-base font-medium tracking-tight">
            <MessageSquareText className="mr-1.5 text-blue-700" size={18} aria-hidden />
            Notification content
            <Help label="template copy">
              Avoid links and private information.{" "}
              {destinations[rule.trigger] === "JOB" &&
                "Use {role} and {company} only for job copy. Allow 36 characters per value."}
              All nine languages are required.
            </Help>
          </h2>
          <div className="rounded-xl bg-blue-50 p-4">
            <div className="mb-3 flex items-center justify-between text-xs font-medium text-blue-800">
              <span>Notification preview</span>
              <span>{languages[lang]}</span>
            </div>
            <div className="flex items-start gap-3 rounded-xl border border-blue-100 bg-white p-3.5 shadow-sm">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-blue-600 text-white">
                <Bell size={18} aria-hidden />
              </span>
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <div className="mb-1 flex justify-between gap-2 text-xs text-[#71717a]">
                  <span>BharatPath</span>
                  <span>Now</span>
                </div>
                <strong>{preview(current.title) || "Notification title"}</strong>
                <p className="whitespace-pre-wrap leading-5 text-[#52525b]">
                  {preview(current.body) || "Your message"}
                </p>
              </div>
            </div>
            {destination && (
              <p className="mt-3 text-xs text-[#52525b]">
                Opens{" "}
                {destination === "JOB"
                  ? "job details"
                  : destination.toLowerCase().replaceAll("_", " ")}
              </p>
            )}
          </div>
          <label className="block font-medium">
            Language
            <SelectDropdown
              ariaLabel="Language"
              value={lang}
              onChange={language}
              containerClassName="mt-1.5"
              options={Object.entries(languages).map(([value, name]) => ({
                value,
                label:
                  name +
                  (item.live &&
                  JSON.stringify(item.live.copies[value]) !== JSON.stringify(rule.copies[value])
                    ? " · changed"
                    : ""),
              }))}
            />
          </label>
          <fieldset disabled={!canEdit || busy} className="space-y-3">
            <label className="block">
              <span className="flex justify-between font-medium">
                Title{" "}
                <span className="text-xs font-normal tabular-nums text-[#71717a]">
                  {current.title.length}/60
                </span>
              </span>
              <input
                className={input}
                maxLength={60}
                value={current.title}
                onChange={(e) => edit("title", e.target.value)}
              />
            </label>
            <label className="block">
              <span className="flex justify-between font-medium">
                Message{" "}
                <span className="text-xs font-normal tabular-nums text-[#71717a]">
                  {current.body.length}/160
                </span>
              </span>
              <textarea
                className={input}
                rows={3}
                maxLength={160}
                value={current.body}
                onChange={(e) => edit("body", e.target.value)}
              />
            </label>
          </fieldset>
          {item.live && (item.draft || dirty) && (
            <details className="rounded-lg bg-zinc-50 p-3">
              <summary className="mb-2 font-medium">Compare with revision {item.revision}</summary>
              <RuleSummary rule={item.live} lang={lang} />
            </details>
          )}
        </section>
        <section className={panel}>
          <h2 className="flex items-center gap-1 text-base font-medium tracking-tight">
            <CalendarClock className="mr-1.5 text-blue-700" size={18} aria-hidden />
            Delivery schedule
            <Help label="delivery rules">
              {streak
                ? "Evening only for opted-in students with an active streak at risk."
                : "Quiet hours and spacing apply. From 21:00 the phone must have reported recent app activity."}
            </Help>
          </h2>
          <label className="block font-medium">
            Notification trigger
            <SelectDropdown
              ariaLabel="Trigger"
              containerClassName="mt-1.5"
              value={rule.trigger}
              disabled={!canEdit || busy}
              onChange={(trigger) =>
                set({ ...rule, trigger, windows: trigger === "streak" ? [3] : rule.windows })
              }
              options={Object.entries(triggers)
                .filter(
                  ([key]) =>
                    clone || !item.live || (key === "streak") === (item.live.trigger === "streak"),
                )
                .map(([value, label]) => ({ value, label }))}
            />
          </label>
          <fieldset className="min-w-0 space-y-5" disabled={!canEdit || busy}>
            {(["days", "windows"] as const).map((key) => (
              <fieldset key={key} className="min-w-0">
                <legend className="mb-2 font-medium">
                  {key === "days" ? "Delivery days" : "Send windows"}
                  {key === "windows" && (
                    <span className="ml-2 text-xs font-normal text-[#71717a]">
                      {streak ? "IST · fixed" : "Student’s local time"}
                    </span>
                  )}
                </legend>
                <div
                  className={
                    "grid gap-1.5 " +
                    (key === "days" ? "grid-cols-4 sm:grid-cols-7" : "grid-cols-3 sm:grid-cols-6")
                  }
                >
                  {(key === "days" ? week : slots)
                    .map((label, i) => ({ label, i }))
                    .sort((a, b) => (key === "days" ? a.i - b.i : a.label.localeCompare(b.label)))
                    .map(({ label, i }) => (
                      <label
                        key={label}
                        className="flex min-h-10 items-center justify-center gap-1 rounded-lg border border-[#e7e7ea] bg-white px-1 text-[13px] font-medium text-[#52525b] has-checked:border-blue-200 has-checked:bg-blue-50 has-checked:text-blue-800 has-focus-visible:ring-2 has-focus-visible:ring-blue-500 has-enabled:cursor-pointer"
                      >
                        <input
                          className="sr-only peer"
                          type="checkbox"
                          checked={rule[key].includes(i)}
                          disabled={streak && key === "windows"}
                          onChange={() => toggle(key, i)}
                        />
                        <Check
                          size={13}
                          strokeWidth={3}
                          className="hidden peer-checked:block"
                          aria-hidden
                        />
                        {label}
                      </label>
                    ))}
                </div>
              </fieldset>
            ))}
            <div className="space-y-3 border-t border-[#e7e7ea] pt-4">
              {limits.map(({ key, label, min, max, unit, hint }) => (
                <div key={key} className="flex items-center justify-between gap-2">
                  <div>
                    <label htmlFor={"rule-" + key} className="font-medium">
                      {label}
                    </label>
                    <Help label={label}>{hint}</Help>
                    <p className="text-xs text-[#71717a]">
                      {min}–{max}
                      {key === "priority" ? " · Higher goes first" : ""}
                    </p>
                  </div>
                  <div className="relative w-32 shrink-0">
                    <input
                      id={"rule-" + key}
                      className={field + " pr-12 tabular-nums"}
                      type="number"
                      min={min}
                      max={max}
                      value={rule[key] || ""}
                      aria-invalid={
                        !Number.isInteger(rule[key]) || rule[key] < min || rule[key] > max
                      }
                      onChange={(e) => set({ ...rule, [key]: Number(e.target.value) })}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-[#71717a]">
                      {unit}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </fieldset>
        </section>
      </div>
      <section
        className={panel + " sm:sticky sm:bottom-0 z-10 shadow-[0_-4px_16px_rgba(15,23,42,0.04)]"}
      >
        {problem && (
          <p role="alert" className="text-rose-700">
            {problem}
          </p>
        )}
        {message && (
          <p role="status" className="rounded-lg bg-slate-100 p-3">
            {message}
          </p>
        )}
        {item.draft && (
          <p>
            Draft author · {item.mine ? "You" : item.author}{" "}
            {item.reviewer && " · Reviewed by " + item.reviewer}
          </p>
        )}
        <fieldset disabled={busy} className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="mr-auto">
            <strong>
              {dirty ? "Unsaved changes" : item.draft ? "Draft review" : "Publishing"}
            </strong>
            <Help label="template approval">
              Saving clears approval. A different reviewer must approve before publishing.
              Publishing keeps paused templates paused.
            </Help>
            <p className="text-[13px] text-[#52525b]">{nextStep}</p>
          </div>
          {canEdit && (
            <button
              className={primary}
              disabled={!dirty || !!problem}
              onClick={() => void run("save")}
            >
              Save draft
            </button>
          )}
          {dirty && (
            <button
              className={btn}
              onClick={() => {
                set(original);
                duplicate(false);
                notify("");
              }}
            >
              Reset edits
            </button>
          )}
          {!dirty && (
            <>
              {item.draft && item.mine && compose && (
                <button className={btn} onClick={() => void run("discard")}>
                  Discard draft
                </button>
              )}
              {item.draft && !item.mine && review && (
                <>
                  {!item.reviewer && (
                    <button className={primary} onClick={() => void run("approve")}>
                      Approve draft
                    </button>
                  )}
                  <button className={btn} onClick={() => void run("reject")}>
                    Reject draft
                  </button>
                </>
              )}
              {send && item.reviewer && (
                <button className={primary} onClick={() => void run("publish")}>
                  Publish revision
                </button>
              )}
              {send && item.live && (
                <button className={btn} onClick={() => void run(item.paused ? "resume" : "pause")}>
                  {item.paused ? "Resume" : "Pause"} automation
                </button>
              )}
            </>
          )}
        </fieldset>
      </section>
      {compose && !dirty && (
        <details className={panel}>
          <summary className="font-semibold">
            <Send size={16} className="mx-1 inline text-blue-700" /> Send a test notification
          </summary>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grow">
              Allowlisted internal test account
              <input
                className={input}
                placeholder="User UUID"
                value={target}
                onChange={(e) => test(e.target.value)}
              />
            </label>
            <button
              className={btn}
              disabled={busy || !target.trim()}
              onClick={() => void run("test")}
            >
              Test {item.draft ? "draft" : "live copy"} in {languages[lang]}
            </button>
          </div>
        </details>
      )}
      <details className={panel}>
        <summary className="font-semibold">
          <History size={16} className="mx-1 inline text-blue-700" /> Published versions ·{" "}
          {languages[lang]} ({item.versions.length})
        </summary>
        {!item.versions.length && <p>No published revisions yet.</p>}
        {item.versions.map((v) => (
          <details key={v.revision} className="space-y-3 border-t border-[#e7e7ea] pt-3">
            <summary className="cursor-pointer">
              Revision {v.revision} · {new Date(v.published_at).toLocaleString("en-IN")} ·{" "}
              {v.publisher ?? "Initial catalog"}
            </summary>
            <RuleSummary rule={v.config} lang={lang} />
            {canEdit && !clone && (
              <button
                className={btn}
                disabled={busy}
                onClick={() => {
                  set(v.config);
                  notify("Version loaded. Save a draft to request review.");
                }}
              >
                Load into editor
              </button>
            )}
          </details>
        ))}
      </details>
    </>
  );
}
