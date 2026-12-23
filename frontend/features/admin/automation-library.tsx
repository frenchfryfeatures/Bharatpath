"use client";

import { useState } from "react";
import { givesWay } from "@/lib/api/error-message";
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
const btn =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium hover:bg-slate-50 disabled:opacity-40";
const primary = "rounded-lg bg-indigo-700 px-4 py-2 font-semibold text-white disabled:opacity-40";
const input =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-slate-900 disabled:bg-slate-50";
const panel = "rounded-2xl border border-slate-200 bg-white p-5 space-y-4";
function status(row: Summary) {
  return [
    row.revision ? (row.paused ? "Paused" : "Live") : "",
    row.approved ? "Approved" : row.editing ? "Draft" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function AutomationLibrary({ close }: { close: () => void }) {
  const list = api.useAutomationListQuery();
  const [selected, select] = useState("");
  const detail = api.useAutomationDetailQuery(selected, { skip: !selected });
  const [q, search] = useState("");
  const [state, filter] = useState("");
  const [trigger, choose] = useState("");
  const [page, turn] = useState(0);
  const [notice, notify] = useState("");
  const [reloading, reload] = useState(false);
  const data = list.currentData;
  const items = data?.items ?? [];
  const rows = items.filter(
    (r) =>
      (!state || status(r).includes(state)) &&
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
    <main className="mx-auto max-w-6xl space-y-4 pb-16 text-sm text-slate-800">
      {!selected && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button className={btn} onClick={close}>
            ← Communications
          </button>
          <button className={btn} onClick={() => void list.refetch()}>
            Refresh
          </button>
        </div>
      )}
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
          <section className={panel}>
            <div>
              <h1 className="text-xl font-semibold">Automated notifications</h1>
              <p className="mt-1 text-slate-600">
                {items.length} templates · {items.filter((r) => r.revision && !r.paused).length}{" "}
                live · {items.filter((r) => r.editing && !r.approved).length} awaiting review ·{" "}
                {items.filter((r) => r.paused).length} paused
              </p>
            </div>
            {!data.enabled && (
              <p className="rounded-lg bg-amber-50 p-3">
                Marketing is disabled in this environment. Streak reminders still go to students who
                agreed to job suggestions, reminders and offers.
              </p>
            )}
            <p>
              Open a template to edit or duplicate it. Marketing targets two pushes per eligible
              day. Extra windows depend on consent, activity and available content.
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              <label>
                Search templates
                <input
                  className={input}
                  value={q}
                  placeholder="Code or English copy"
                  onChange={(e) => {
                    search(e.target.value);
                    turn(0);
                  }}
                />
              </label>
              <label>
                Trigger
                <select
                  className={input}
                  value={trigger}
                  onChange={(e) => {
                    choose(e.target.value);
                    turn(0);
                  }}
                >
                  <option value="">All triggers</option>
                  {Object.entries(triggers).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select
                  className={input}
                  value={state}
                  onChange={(e) => {
                    filter(e.target.value);
                    turn(0);
                  }}
                >
                  <option value="">All statuses</option>
                  {["Live", "Draft", "Approved", "Paused"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>
          <section className={panel}>
            <p>
              Last 28 days across revisions · Accepted by the provider, recorded push taps and
              attributed conversions. A missing tap does not establish whether someone saw the
              message.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[690px] text-left">
                <thead>
                  <tr>
                    {["Template", "Status", "Accepted", "Taps", "Converted"].map((label) => (
                      <th key={label} className="p-2">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(index * 12, index * 12 + 12).map((r) => (
                    <tr key={r.code} className="border-t border-slate-200">
                      <td className="max-w-sm p-2">
                        <button
                          className="font-semibold text-indigo-700 hover:underline"
                          onClick={() => open(r.code)}
                        >
                          {r.code}
                        </button>{" "}
                        · {triggers[r.trigger]}
                        <p className="mt-1 text-slate-600">
                          {r.title} — {r.body}
                        </p>
                      </td>
                      <td className="p-2">{status(r)}</td>
                      {[r.accepted, r.taps, r.converted].map((v, i) => (
                        <td key={i} className="p-2 tabular-nums">
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between">
              <button className={btn} disabled={!index} onClick={() => turn(index - 1)}>
                Previous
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
                Next
              </button>
            </div>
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
      <p className="text-xs text-slate-600">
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
          : rule.priority < 1 ||
              rule.priority > 100 ||
              rule.ttl < 5 ||
              rule.ttl > 55 ||
              rule.cooldown < 1 ||
              rule.cooldown > 30 ||
              ![rule.priority, rule.ttl, rule.cooldown].every(Number.isInteger)
            ? "Check the number ranges."
            : "";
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
      const error = e as { data?: { code?: string; detail?: string } };
      notify(
        error.data?.code === "refresh_template"
          ? clone
            ? "This code is in use. Choose a different code."
            : "Another staff member updated this template. Reopen it before editing."
          : [
              error.data?.code?.replaceAll("_", " "),
              typeof error.data?.detail === "string" ? error.data.detail : "",
            ]
              .filter(Boolean)
              .join(" · ") ||
              "Unable to update. Check permissions, translations, lengths and placeholders.",
      );
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          className={btn}
          disabled={busy}
          onClick={() => {
            if (!dirty || window.confirm("Discard unsaved edits?")) back();
          }}
        >
          ← All templates
        </button>
        <h1 className="text-xl font-semibold">{item.code}</h1>
        <span>
          {item.live
            ? (item.paused ? "Paused" : "Live") + " · revision " + item.revision
            : "Unpublished"}
          {item.draft ? (item.reviewer ? " · Approved" : " · Draft") : ""}
        </span>
      </div>
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">
            {clone ? "Duplicate template" : item.draft ? "Review draft" : "Template settings"}
          </h2>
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
              {clone ? "Cancel duplicate" : "Duplicate template"}
            </button>
          )}
        </div>
        {clone && (
          <label className="block">
            New template code
            <input
              className={input}
              value={newCode}
              onChange={(e) => name(e.target.value)}
              placeholder="student-tips-01"
            />
          </label>
        )}
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <label className="block">
              Language
              <select className={input} value={lang} onChange={(e) => language(e.target.value)}>
                {Object.entries(languages).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                    {item.live &&
                    JSON.stringify(item.live.copies[k]) !== JSON.stringify(rule.copies[k])
                      ? " · changed"
                      : ""}
                  </option>
                ))}
              </select>
            </label>
            <fieldset disabled={!canEdit || busy} className="space-y-3">
              <label className="block">
                Title · {current.title.length}/60
                <input
                  className={input}
                  maxLength={60}
                  value={current.title}
                  onChange={(e) => edit("title", e.target.value)}
                />
              </label>
              <label className="block">
                Body · {current.body.length}/160
                <textarea
                  className={input}
                  rows={3}
                  maxLength={160}
                  value={current.body}
                  onChange={(e) => edit("body", e.target.value)}
                />
              </label>
            </fieldset>
            <p className="text-xs text-slate-600">
              All nine translations are required. Avoid links and private information.{" "}
              {destinations[rule.trigger] === "JOB" &&
                "Use {role} and {company} only for job copy. Allow 36 characters per value."}
            </p>
            <div className="rounded-xl bg-indigo-50 p-4">
              <p className="mb-2 text-xs font-semibold uppercase text-indigo-700">
                Push preview · {languages[lang]}
              </p>
              <strong>{preview(current.title)}</strong>
              <p>{preview(current.body)}</p>
              <p className="mt-2 text-xs">Opens {destinations[rule.trigger]}</p>
            </div>
            {item.live && (item.draft || dirty) && (
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="mb-2 text-xs uppercase">Published revision {item.revision}</p>
                <RuleSummary rule={item.live} lang={lang} />
              </div>
            )}
          </div>
          <fieldset disabled={!canEdit || busy} className="space-y-4">
            <label className="block">
              Trigger
              <select
                className={input}
                value={rule.trigger}
                onChange={(e) =>
                  set({
                    ...rule,
                    trigger: e.target.value,
                    windows: e.target.value === "streak" ? [3] : rule.windows,
                  })
                }
              >
                {Object.entries(triggers)
                  .filter(
                    ([k]) =>
                      clone || !item.live || (k === "streak") === (item.live.trigger === "streak"),
                  )
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
            {(["days", "windows"] as const).map((key) => (
              <fieldset key={key} className="flex flex-wrap gap-2">
                <legend className="mb-2">
                  {key === "days"
                    ? "Days"
                    : "Window starts · " + (streak ? "IST" : "student local time")}
                </legend>
                {(key === "days" ? week : slots)
                  .map((label, i) => ({ label, i }))
                  .sort((a, b) => (key === "days" ? a.i - b.i : a.label.localeCompare(b.label)))
                  .map(({ label, i }) => (
                    <label key={label} className="rounded-md bg-slate-50 p-2">
                      <input
                        type="checkbox"
                        checked={rule[key].includes(i)}
                        disabled={streak && key === "windows"}
                        onChange={() => toggle(key, i)}
                      />{" "}
                      {label}
                    </label>
                  ))}
              </fieldset>
            ))}
            <p className="text-xs text-slate-600">
              {streak
                ? "Evening only for opted-in students with an active streak at risk."
                : "Quiet hours and spacing apply. From 21:00 the phone must have reported recent app activity."}
            </p>
            {(["priority", "cooldown", "ttl"] as const).map((k, i) => (
              <label key={k} className="block">
                {
                  [
                    "Priority within the trigger group (1–100)",
                    "Repeat cooldown in days (1–30)",
                    "Expires after minutes (5–55)",
                  ][i]
                }
                <input
                  className={input}
                  type="number"
                  min={i === 2 ? 5 : 1}
                  max={[100, 30, 55][i]}
                  value={rule[k] || ""}
                  onChange={(e) => set({ ...rule, [k]: Number(e.target.value) })}
                />
              </label>
            ))}
          </fieldset>
        </div>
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
        <fieldset
          disabled={busy}
          className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4"
        >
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
        <p className="text-xs text-slate-600">
          Saving clears approval. A different reviewer must approve before publishing. Publishing
          keeps paused templates paused.
        </p>
        {compose && !dirty && (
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
        )}
      </section>
      <section className={panel}>
        <h2 className="font-semibold">Published versions · {languages[lang]}</h2>
        {!item.versions.length && <p>No published revisions yet.</p>}
        {item.versions.map((v) => (
          <details key={v.revision} className="space-y-3 border-t border-slate-200 pt-3">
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
      </section>
    </>
  );
}
