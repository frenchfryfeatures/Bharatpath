"use client";

import { AutomationLibrary } from "./automation-library";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { usePageHeader } from "@/components/layout/header-context";
import { useMayAct } from "./shared/use-staff";
import { baseApi } from "@/store/api/base-api";

type Person = { id: string; label: string; pool: string };
const languages: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  bn: "Bengali",
  mr: "Marathi",
  pa: "Punjabi",
  te: "Telugu",
  ta: "Tamil",
  gu: "Gujarati",
  kn: "Kannada",
};
type Translation = { title: string; body: string };
type Results = {
  routes: Array<{
    source: string;
    variant: string;
    destination: string;
    language: string;
    repeats: number;
    withdrawals: number;
    opportunities: number;
    accepted: number;
    taps: number;
    converted: number;
    people: number;
    saves: number;
    applications: number;
    resumes: number;
    lessons: number;
    interviews: number;
    completed_mocks: number;
  }>;
  cohorts: Array<{ arm: string; accounts: number; acted: number }>;
  mail: {
    configured: boolean;
    accepted: number;
    delivered: number;
    permanent: number;
    complaints: number;
    suppressed: number;
    transient: number;
    unknown: number;
    undetermined: number;
    debit_failures: number;
    debit_blocked: number;
    last_feedback: string | null;
  };
};
type Campaign = {
  languages: Array<{
    copy_locale: string;
    selected: number;
    accepted: number;
    taps: number;
    opened: number;
    converted: number;
  }>;
  translations: Record<string, Translation>;
  converted: number;
  applications: number;
  saves: number;
  resumes: number;
  lessons: number;
  interviews: number;
  completed_mocks: number;
  id: string;
  title: string;
  body: string;
  purpose: string;
  audience: string;
  destination: string;
  reason: string;
  status: string;
  scheduled_at: string;
  expires_at: string;
  tested_at: string | null;
  author_id: string;
  approved_by: string | null;
  published_by: string | null;
  total: number;
  displayed: number;
  display_only: number;
  no_activity: number;
  opened: number;
  accepted: number;
  receipts: number;
  taps: number;
  marked_read: number;
  failed: number;
  excluded: number;
  pending: number;
  unconfirmed: number;
  dismissed: number;
  inbox: number;
  first_hour: number;
  first_day: number;
};
type Recipient = {
  conversions: Record<string, string>;
  locale: string;
  copy_locale: string;
  user_id: string;
  email: string | null;
  channel: string;
  platforms: string | null;
  delivery: string;
  reason: string | null;
  attempts: number;
  devices: number;
  released_at: string | null;
  accepted_at: string | null;
  receipt_at: string | null;
  displayed_at: string | null;
  opened_at: string | null;
  read_at: string | null;
  push_opened_at: string | null;
  dismissed_at: string | null;
};
type Counts = {
  fallback: number;
  selected: number;
  eligible: number;
  devices: number;
  excluded: Record<string, number>;
};
const url = "/admin/communications";
const api = baseApi.injectEndpoints({
  endpoints: (b) => ({
    outcomes: b.query<Results, number>({
      query: (days) => ({ url: url + "/outcomes", params: { days } }),
    }),
    campaigns: b.query<Campaign[], number>({ query: (offset) => ({ url, params: { offset } }) }),
    lookupRecipient: b.query<Person[], string>({
      query: (q) => ({ url: url + "/people", params: { q } }),
      keepUnusedDataFor: 0,
    }),
    recipientReport: b.query<
      { total: number; items: Recipient[] },
      { id: string; offset: number; view: string; q: string }
    >({
      query: ({ id, ...params }) => ({ url: url + "/" + id + "/recipients", params }),
      keepUnusedDataFor: 0,
    }),
    campaignAction: b.mutation<
      { id?: string; status?: string } & Counts,
      { path: string; body?: object }
    >({ query: ({ path, body }) => ({ url: url + path, method: "POST", body }) }),
  }),
});
const box = "rounded-2xl border border-slate-200 bg-white p-5";
const field = "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const btn =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium hover:bg-slate-50 disabled:opacity-40";
const primary =
  "rounded-lg bg-indigo-700 px-4 py-2 font-semibold text-white hover:bg-indigo-800 disabled:opacity-40";
function date(s: string | null) {
  return s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
}
function explanation(e: unknown) {
  const r = e as { data?: { code?: string; detail?: unknown; title?: string } };
  const d = r?.data;
  return (
    [d?.title, d?.code?.replaceAll("_", " "), typeof d?.detail === "string" ? d.detail : null]
      .filter(Boolean)
      .join(" · ") || "Could not complete this action. Check the details and permissions."
  );
}
function Composer({ initial, done }: { initial: string; done: () => void }) {
  const [q, setQ] = useState(initial);
  const [lookup, result] = api.useLazyLookupRecipientQuery();
  const [people, setPeople] = useState<Person[]>([]);
  const [form, set] = useState({
    title: "",
    body: "",
    purpose: "SERVICE",
    destination: "INBOX",
    reason: "",
    audience: "SELECTED",
    scheduled_at: "",
    expires_at: "",
    inbox_only: false,
  });
  const [translations, translate] = useState<Record<string, Translation>>({});
  const [language, choose] = useState("en");
  function localize(variant: Translation) {
    const next = { ...translations };
    if (!variant.title && !variant.body) delete next[language];
    else next[language] = variant;
    translate(next);
    show(null);
    warn("");
  }
  const variant = translations[language] ?? { title: "", body: "" };
  const [preview, show] = useState<Counts | null>(null);
  const [error, warn] = useState("");
  const [key, setKey] = useState("");
  const [act, state] = api.useCampaignActionMutation();
  const promo = form.purpose === "MARKETING";
  function change(patch: Partial<typeof form>) {
    show(null);
    warn("");
    set({ ...form, ...patch });
  }
  async function submit(save: boolean) {
    warn("");
    try {
      const request_key = save ? key : crypto.randomUUID();
      setKey(request_key);
      const body = {
        ...form,
        translations,
        request_key,
        users: form.audience === "SELECTED" ? people.map((p) => p.id) : [],
        scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).toISOString() : null,
        expires_at: new Date(form.expires_at).toISOString(),
      };
      const res = await act({ path: save ? "" : "/preview", body }).unwrap();
      if (save) done();
      else show(res);
    } catch (e) {
      warn(explanation(e));
    }
  }
  return (
    <form
      className={box + " grid gap-4 md:grid-cols-2"}
      onSubmit={(e) => {
        e.preventDefault();
        void submit(!!preview);
      }}
    >
      <h2 className="text-lg font-semibold md:col-span-2">Compose notification</h2>
      <label>
        Purpose
        <select
          className={field}
          value={form.purpose}
          onChange={(e) =>
            change({
              purpose: e.target.value,
              audience: "SELECTED",
              destination: e.target.value === "MARKETING" ? "JOBS" : "INBOX",
              inbox_only: false,
            })
          }
        >
          <option value="SERVICE">Service update</option>
          <option value="MARKETING">Marketing · opt-in only</option>
        </select>
      </label>
      <label>
        Audience
        <select
          className={field}
          value={form.audience}
          onChange={(e) =>
            change({ audience: e.target.value, destination: promo ? "JOBS" : "INBOX" })
          }
        >
          {["SELECTED", "CANDIDATES", ...(promo ? [] : ["EMPLOYERS", "COLLEGES", "STAFF"])].map(
            (s) => (
              <option key={s} value={s}>
                {s === "SELECTED" ? "Selected accounts" : "All " + s.toLowerCase()}
              </option>
            ),
          )}
        </select>
      </label>
      {form.audience === "SELECTED" && (
        <div className="space-y-2 md:col-span-2">
          <div className="flex gap-2">
            <input
              className={field}
              value={q}
              aria-label="Find recipient"
              placeholder="Exact email or account ID"
              onChange={(e) => setQ(e.target.value)}
            />
            <button
              className={btn}
              type="button"
              disabled={q.trim().length < 3 || result.isFetching}
              onClick={() => void lookup(q.trim())}
            >
              Find
            </button>
          </div>
          {result.isError && <p role="alert">Could not search accounts.</p>}
          {result.data?.length === 0 && <p>No active account found.</p>}
          {result.data?.map((p) => (
            <button
              className={btn}
              key={p.id}
              type="button"
              disabled={people.some((r) => r.id === p.id)}
              onClick={() => {
                setPeople([...people, p]);
                show(null);
              }}
            >
              Add {p.label} · {p.pool} · {p.id.slice(-8)}
            </button>
          ))}
          <div className="flex flex-wrap gap-2">
            {people.map((p) => (
              <button
                key={p.id}
                className={btn}
                type="button"
                onClick={() => {
                  setPeople(people.filter((x) => x.id !== p.id));
                  show(null);
                }}
              >
                {p.label} · {p.id.slice(-8)} ×
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="space-y-3">
        {!promo && form.audience === "SELECTED" && people.length === 1 && (
          <button
            className={btn}
            type="button"
            onClick={() =>
              change({
                title: "Support update",
                body: "Your support request has an update. Open Support to review it.",
                destination: "SUPPORT",
              })
            }
          >
            Use support follow-up template
          </button>
        )}
        <label>
          English title · {form.title.length}/45
          <input
            required
            minLength={3}
            maxLength={45}
            className={field}
            value={form.title}
            onChange={(e) => change({ title: e.target.value })}
          />
        </label>
        <label>
          English message · {form.body.length}/120
          <textarea
            required
            minLength={5}
            maxLength={120}
            className={field}
            value={form.body}
            onChange={(e) => change({ body: e.target.value })}
          />
        </label>
        <label>
          Case reference or internal reason
          <input
            required
            minLength={4}
            maxLength={200}
            className={field}
            value={form.reason}
            onChange={(e) => change({ reason: e.target.value })}
          />
        </label>
      </div>
      <div className="space-y-3 rounded-xl bg-slate-100 p-4">
        <label>
          Preview language
          <select className={field} value={language} onChange={(e) => choose(e.target.value)}>
            {Object.entries(languages).map(([code, name]) => (
              <option value={code} key={code}>
                {name}
                {translations[code] ? " · added" : ""}
              </option>
            ))}
          </select>
        </label>
        {language !== "en" && (
          <>
            <label>
              {languages[language]} title
              <input
                value={variant.title}
                maxLength={45}
                minLength={3}
                className={field}
                required={!!variant.body}
                onChange={(e) => localize({ ...variant, title: e.target.value })}
              />
            </label>
            <label>
              {languages[language]} message
              <textarea
                value={variant.body}
                className={field}
                maxLength={120}
                minLength={5}
                required={!!variant.title}
                onChange={(e) => localize({ ...variant, body: e.target.value })}
              />
            </label>
            <button className={btn} type="button" onClick={() => localize({ title: "", body: "" })}>
              Use English fallback
            </button>
          </>
        )}
        <p>
          English is used where no translation has been added. Review every version before approval.
        </p>
        {["iOS", "Android"].map((os) => (
          <div key={os}>
            <p className="mb-1 text-xs text-slate-600">{os} preview</p>
            <div className={os === "iOS" ? "rounded-2xl bg-white p-3" : "rounded-lg bg-white p-3"}>
              <span className="text-xs text-indigo-700">BharatPath · now</span>
              <p className="break-words font-semibold">
                {variant.title || form.title || "Notification title"}
              </p>
              <p className="break-words">{variant.body || form.body || "Message preview"}</p>
            </div>
          </div>
        ))}
        <p className="text-xs">
          Keep private details, links and account credentials off the lock screen.
        </p>
      </div>
      <label>
        Open when tapped
        <select
          className={field}
          value={form.destination}
          onChange={(e) => change({ destination: e.target.value })}
        >
          {(promo
            ? ["JOBS", "PROFILE", "INTERVIEWS", "COURSES"]
            : form.audience === "SELECTED"
              ? ["INBOX", "SUPPORT", "SUBSCRIPTION", "APPLICATIONS", "PROFILE", "INTERVIEWS"]
              : ["INBOX"]
          ).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <div className="self-center">
        {promo ? (
          "Push only, to students who agreed · shared spacing and quiet hours"
        ) : (
          <label>
            <input
              type="checkbox"
              checked={form.inbox_only}
              onChange={(e) => change({ inbox_only: e.target.checked })}
            />{" "}
            Inbox only, without phone alerts
          </label>
        )}
      </div>
      <label>
        Schedule · local time, blank for after publication
        <input
          type="datetime-local"
          className={field}
          value={form.scheduled_at}
          onChange={(e) => change({ scheduled_at: e.target.value })}
        />
      </label>
      <label>
        Expire by · local time
        <input
          required
          type="datetime-local"
          className={field}
          value={form.expires_at}
          onChange={(e) => change({ expires_at: e.target.value })}
        />
      </label>
      {preview && (
        <div className="space-y-1 rounded-xl bg-indigo-50 p-4 md:col-span-2">
          <strong>
            {preview.selected} selected · {preview.eligible} eligible for push · {preview.devices}{" "}
            registered devices
          </strong>
          <p>
            {Object.entries(preview.excluded)
              .map(([k, v]) => k.replaceAll("_", " ") + " " + v)
              .join(" · ")}
          </p>
          <p>
            {preview.fallback} selected accounts would use English instead of their preferred
            language.
          </p>
          <p>Eligibility is checked again at delivery. A draft requires independent approval.</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button
          className={primary}
          disabled={state.isLoading || (!form.inbox_only && preview?.eligible === 0)}
        >
          {preview ? "Save for approval" : "Preview audience"}
        </button>
        {error && (
          <span role="alert" className="text-red-700">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}

function Report({ id }: { id: string }) {
  const [filters, set] = useState({ id, view: "ALL", q: "", offset: 0 });
  const [query, search] = useState("");
  const { currentData: data, isFetching, isError, refetch } = api.useRecipientReportQuery(filters);
  return (
    <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
      <h3 className="font-semibold">Recipient activity</h3>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          set({ ...filters, q: query, offset: 0 });
        }}
      >
        <select
          aria-label="Recipient activity"
          className={field + " max-w-60"}
          value={filters.view}
          onChange={(e) => set({ ...filters, view: e.target.value, offset: 0 })}
        >
          {Object.entries({
            ALL: "Everyone",
            DISPLAYED: "Shown in inbox",
            DISPLAY_ONLY: "Shown without open",
            NO_ACTIVITY: "No display or open recorded",
            OPENED: "Confirmed opens",
            NO_OPEN: "No confirmed open",
            TAPPED: "Push tapped",
            DELIVERED: "Positive receipt",
            ACCEPTED_NO_OPEN: "Accepted without open",
            CONVERTED: "Converted after tap",
            TAP_WITHOUT_ACTION: "Tap without conversion",
            READ_ONLY: "Marked read only",
            UNREAD: "No read marker",
            FAILED: "Delivery failed",
            EXCLUDED: "Excluded",
          }).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input
          className={field + " max-w-64"}
          placeholder="Email or account ID"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button className={btn}>Search</button>
        <button className={btn} type="button" onClick={() => void refetch()}>
          Refresh
        </button>
      </form>
      {isError && <p role="alert">Recipient report unavailable. Check your access.</p>}
      {isFetching && <p>Loading…</p>}
      {data && (
        <>
          <p>{data.total} matching accounts</p>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-xs">
              <thead>
                <tr>
                  {[
                    "Account",
                    "Channel",
                    "Delivery",
                    "Accepted",
                    "Receipt",
                    "Inbox shown",
                    "Opened",
                    "Push tap",
                    "Marked read",
                    "Dismissed",
                    "Conversions",
                  ].map((k) => (
                    <th className="p-2" key={k}>
                      {k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.user_id} className="border-t border-slate-200">
                    <td className="p-2">
                      {r.email || "Account"}
                      <div className="text-slate-500">{r.user_id}</div>
                    </td>
                    <td>
                      {r.channel === "IN_APP" ? "Inbox" : r.channel} · {languages[r.copy_locale]}
                      {r.locale !== r.copy_locale ? " (fallback)" : ""}
                      <br />
                      {r.platforms} · {r.devices} devices
                    </td>
                    <td>
                      {r.delivery}
                      <br />
                      {r.reason} · {r.attempts ?? 0} attempts
                    </td>
                    {[
                      r.accepted_at,
                      r.receipt_at,
                      r.displayed_at,
                      r.opened_at,
                      r.push_opened_at,
                      r.read_at,
                      r.dismissed_at,
                    ].map((s, i) => (
                      <td className="min-w-24 p-2" key={i}>
                        {date(s)}
                      </td>
                    ))}
                    <td className="min-w-32">
                      {Object.entries(r.conversions).map(([action, time]) => (
                        <p key={action}>
                          {action} · {date(time)}
                        </p>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-2">
            <button
              className={btn}
              disabled={!filters.offset}
              onClick={() => set({ ...filters, offset: filters.offset - 50 })}
            >
              Previous
            </button>
            <button
              className={btn}
              disabled={filters.offset + 50 >= data.total}
              onClick={() => set({ ...filters, offset: filters.offset + 50 })}
            >
              Next 50
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default function Communications() {
  usePageHeader("Communications", "Send updates and review recipient activity");
  const user = useSearchParams().get("user") ?? "";
  const compose = useMayAct("communications.compose"),
    approve = useMayAct("communications.approve"),
    send = useMayAct("communications.send"),
    canInspect = useMayAct("communications.recipients"),
    canSeeContact = useMayAct("candidate_contact.view");
  const report = canInspect && canSeeContact;
  const [library, toggleLibrary] = useState(false);
  const [writing, write] = useState(!!user);
  const [offset, page] = useState(0);
  const [selected, select] = useState("");
  const {
    currentData: items,
    isError,
    refetch,
    isLoading,
  } = api.useCampaignsQuery(offset, { pollingInterval: 30000, skipPollingIfUnfocused: true });
  const [act, state] = api.useCampaignActionMutation();
  const [message, notify] = useState("");
  const [testLocale, setTestLocale] = useState("en");
  const [testUser, test] = useState("");
  async function run(c: Campaign, action: string) {
    if (
      !window.confirm(
        action.toUpperCase() +
          " · " +
          c.title +
          " — " +
          (action === "test" ? "one internal device account" : c.total + " selected accounts") +
          "?\n" +
          c.purpose +
          " · " +
          c.audience +
          " · " +
          c.excluded +
          " excluded from push" +
          "\n" +
          c.body +
          "\nOpens " +
          c.destination +
          " · " +
          date(c.scheduled_at) +
          " to " +
          date(c.expires_at) +
          "\nAlready submitted pushes cannot be recalled.",
      )
    )
      return;
    try {
      await act({
        path: "/" + c.id + "/" + action,
        body: action === "test" ? { user_id: testUser.trim(), locale: testLocale } : undefined,
      }).unwrap();
      notify(
        action === "test"
          ? "Test queued. Wait for provider acceptance before approval."
          : "Campaign updated.",
      );
      void refetch();
    } catch (e) {
      notify(explanation(e));
    }
  }
  if (library) return <AutomationLibrary close={() => toggleLibrary(false)} />;
  return (
    <main className="mx-auto max-w-6xl space-y-4 pb-16 text-sm text-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Notification history</h1>
        <div className="flex flex-wrap gap-2">
          <button className={btn} onClick={() => toggleLibrary(true)}>
            Automated notifications
          </button>
          <button className={btn} onClick={() => void refetch()}>
            Refresh
          </button>
          {compose && (
            <button className={primary} onClick={() => write(!writing)}>
              {writing ? "Close composer" : "Compose notification"}
            </button>
          )}
        </div>
      </div>
      <Outcomes />
      {writing && compose && (
        <Composer
          initial={user}
          done={() => {
            write(false);
            page(0);
            notify("Draft saved for independent review.");
            void refetch();
          }}
        />
      )}
      {message && (
        <p className={box} role="status">
          {message}
        </p>
      )}
      <p className="text-slate-600">
        An inbox display means at least half the notice was visible for one second. An open means an
        authenticated inbox open or push tap. A receipt cannot confirm that someone saw the alert.
        Marking all as read never counts as an open.
      </p>
      {isLoading && <p>Loading campaigns…</p>}
      {isError && <p role="alert">Could not load campaigns.</p>}
      {items?.length === 0 && <p className={box}>No campaigns on this page.</p>}
      {items?.map((c) => (
        <section key={c.id} className={box}>
          <button
            className="flex w-full flex-wrap items-center justify-between gap-3 text-left"
            onClick={() => {
              setTestLocale("en");
              select(selected === c.id ? "" : c.id);
            }}
            aria-expanded={selected === c.id}
          >
            <span>
              <span className="text-xs font-semibold text-indigo-700">
                {c.status} · {c.purpose}
              </span>
              <span className="mt-1 block text-base font-semibold">{c.title}</span>
              <span className="text-xs text-slate-600">
                {c.audience} · {date(c.scheduled_at)}
              </span>
            </span>
            <span>
              {c.total} selected · {c.opened} opened · {c.taps} taps {selected === c.id ? "−" : "+"}
            </span>
          </button>
          {selected === c.id && (
            <div className="mt-4 space-y-4">
              <p className="rounded-xl bg-slate-50 p-4">{c.body}</p>
              {Object.entries(c.translations).map(([lang, variant]) => (
                <div className="rounded-lg border border-slate-200 p-3" key={lang}>
                  <strong>
                    {languages[lang]} · {variant.title}
                  </strong>
                  <p>{variant.body}</p>
                </div>
              ))}
              {c.languages.map((variant) => (
                <p key={variant.copy_locale} className="text-xs text-slate-700">
                  {languages[variant.copy_locale]} · {variant.selected} selected ·{" "}
                  {variant.accepted} accepted · {variant.opened} opens · {variant.taps} taps
                  {c.purpose === "MARKETING" && ` · ${variant.converted} conversions`}
                </p>
              ))}
              <p>
                Opens {c.destination} · Expires {date(c.expires_at)} · {c.reason}
              </p>
              <p className="break-words text-xs text-slate-600">
                Author {c.author_id} · Approver {c.approved_by || "Pending"} · Publisher{" "}
                {c.published_by || "Pending"} · Test accepted {date(c.tested_at)}
              </p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {Object.entries({
                  Selected: c.total,
                  ...(c.purpose === "MARKETING"
                    ? {
                        "Converted after tap": c.converted,
                        "Tap conversion rate": percent(c.converted, c.taps),
                        "Job saves": c.saves,
                        Applications: c.applications,
                        "Lessons completed": c.lessons,
                        "Interviews started": c.interviews,
                        "Interviews completed": c.completed_mocks,
                        "Resumes confirmed": c.resumes,
                      }
                    : {}),
                  "In inbox": c.inbox,
                  "Provider accepted": c.accepted,
                  "Positive receipts": c.receipts,
                  Pending: c.pending,
                  "Shown in inbox": c.displayed,
                  "Shown without open": c.display_only,
                  "No display or open recorded": c.no_activity,
                  Opened: c.opened,
                  "No confirmed open": c.unconfirmed,
                  "Push taps": c.taps,
                  "Marked read": c.marked_read,
                  "Opened within 1h": c.first_hour,
                  "Opened within 24h": c.first_day,
                  Failed: c.failed,
                  Excluded: c.excluded,
                  Dismissed: c.dismissed,
                  "Open rate of selected": c.total
                    ? ((100 * c.opened) / c.total).toFixed(1) + "%"
                    : "—",
                  "Tap rate per accepted": c.accepted
                    ? ((100 * c.taps) / c.accepted).toFixed(1) + "%"
                    : "—",
                }).map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-slate-200 p-3">
                    <div className="text-xs text-slate-600">{k}</div>
                    <strong className="text-xl tabular-nums">{v}</strong>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {compose && c.status === "DRAFT" && (
                  <select
                    aria-label="Test language"
                    className={field + " max-w-48"}
                    value={testLocale}
                    onChange={(e) => setTestLocale(e.target.value)}
                  >
                    {["en", ...Object.keys(c.translations)].map((code) => (
                      <option value={code} key={code}>
                        {languages[code]}
                      </option>
                    ))}
                  </select>
                )}
                {compose && c.status === "DRAFT" && (
                  <input
                    className={field + " max-w-xs"}
                    placeholder="Allowlisted test account ID"
                    value={testUser}
                    onChange={(e) => test(e.target.value)}
                  />
                )}
                {[
                  compose && c.status === "DRAFT" && "test",
                  approve && c.status === "DRAFT" && "approve",
                  send && c.status === "APPROVED" && "publish",
                  send && ["SCHEDULED", "SENDING"].includes(c.status) && "pause",
                  send && c.status === "PAUSED" && "resume",
                  send && !["COMPLETED", "EXPIRED", "CANCELLED"].includes(c.status) && "cancel",
                ].map(
                  (a) =>
                    a && (
                      <button
                        key={a}
                        disabled={state.isLoading || (a === "test" && !testUser.trim())}
                        className={btn + " capitalize"}
                        onClick={() => void run(c, a)}
                      >
                        {a}
                      </button>
                    ),
                )}
              </div>
              {report && <Report id={c.id} />}
            </div>
          )}
        </section>
      ))}
      <div className="flex gap-2">
        <button className={btn} disabled={!offset} onClick={() => page(offset - 30)}>
          Newer
        </button>
        <button className={btn} disabled={items?.length !== 30} onClick={() => page(offset + 30)}>
          Older
        </button>
      </div>
    </main>
  );
}

function percent(n: number, total: number) {
  return total ? ((100 * n) / total).toFixed(1) + "%" : "—";
}

function Outcomes() {
  const [days, setDays] = useState(28);
  const { currentData: data, isError, isFetching, refetch } = api.useOutcomesQuery(days);
  const treatment = data?.cohorts.find((c) => c.arm === "treatment"),
    control = data?.cohorts.find((c) => c.arm === "holdout");
  const mail = data?.mail;
  return (
    <section className={box + " space-y-4"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Marketing conversions</h2>
        <div className="flex gap-2">
          <select
            aria-label="Reporting period"
            value={days}
            className={field}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {[7, 28, 90].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
          <button type="button" className={btn + " shrink-0"} onClick={() => void refetch()}>
            Refresh
          </button>
        </div>
      </div>
      <p className="text-xs leading-5 text-slate-600">
        Each action is credited to the latest matching marketing tap within 48 hours. A converted
        notice counts once, even if it led to both a save and an application. Recent sends can still
        convert. Repeat sends count acceptances after the first per person in this period. Opt-outs
        count withdrawals within 48 hours of the latest accepted promotion. Neither proves
        causation.
      </p>
      {isError && <p role="alert">Unable to load outcomes. Try refreshing.</p>}
      {isFetching && <p>Updating…</p>}
      {data && (
        <>
          {!data.routes.length ? (
            <p>No released marketing notifications in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-xs tabular-nums">
                <thead>
                  <tr>
                    {[
                      "Source",
                      "Message",
                      "Destination",
                      "Language",
                      "Released",
                      "Accepted",
                      "Taps",
                      "Converted",
                      "Per tap",
                      "People",
                      "Saves",
                      "Applications",
                      "Lessons",
                      "Interviews started",
                      "Interviews completed",
                      "Resumes",
                      "Repeat sends",
                      "Opt-outs",
                    ].map((h) => (
                      <th className="p-2" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.routes.map((r) => (
                    <tr
                      key={r.source + r.destination + r.language + r.variant}
                      className="border-t border-slate-200"
                    >
                      {[
                        r.source,
                        (r.variant ?? "default").replace(/([A-Z0-9])/g, " $1"),
                        r.destination,
                        languages[r.language],
                        r.opportunities,
                        r.accepted,
                        r.taps,
                        r.converted,
                        percent(r.converted, r.taps),
                        r.people,
                        r.saves,
                        r.applications,
                        r.lessons,
                        r.interviews,
                        r.completed_mocks,
                        r.resumes,
                        r.repeats,
                        r.withdrawals,
                      ].map((v, i) => (
                        <td key={i} className="p-2">
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <details>
            <summary className="cursor-pointer font-semibold">
              Comparison group · 48-hour activity
            </summary>
            <p className="my-2 text-xs">
              One observation per eligible account after its first automated slot in this period.
              Includes qualifying activity without a tap. Both groups need a complete 48-hour
              window.
            </p>
            {data.cohorts.map((c) => (
              <p key={c.arm}>
                {c.arm === "holdout" ? "Marketing withheld" : "Marketing enabled"} · {c.acted} of{" "}
                {c.accounts} active ({percent(c.acted, c.accounts)})
              </p>
            ))}
            {treatment && control ? (
              <p>
                Observed difference ·{" "}
                {(
                  100 *
                  (treatment.acted / treatment.accounts - control.acted / control.accounts)
                ).toFixed(2)}{" "}
                percentage points
              </p>
            ) : (
              <p>Insufficient comparison data.</p>
            )}
          </details>
        </>
      )}
      {mail && (
        <details className="border-t border-slate-200 pt-4">
          <summary className="cursor-pointer font-semibold">
            Email delivery · {mail.configured ? "Feedback configured" : "Feedback not configured"} ·{" "}
            {mail.permanent} permanent bounces · {mail.complaints} complaints
          </summary>
          <div className="my-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            {Object.entries({
              "Accepted by SES": mail.accepted,
              Delivered: mail.delivered,
              "Permanent bounces": mail.permanent,
              "Temporary bounces": mail.transient,
              Undetermined: mail.undetermined,
              Complaints: mail.complaints,
              "No feedback": mail.unknown,
              "Blocked before sending": mail.suppressed,
            }).map(([label, value]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs">{label}</p>
                <strong className="text-lg">{value}</strong>
              </div>
            ))}
          </div>
          {mail.debit_failures + mail.debit_blocked > 0 && (
            <p className="text-red-800">
              {mail.debit_failures} failed and {mail.debit_blocked} blocked pre-debit emails need
              reconciliation.
            </p>
          )}
          <p className="text-xs text-slate-600">
            Product email only. Last feedback for these sends · {date(mail.last_feedback)}
          </p>
        </details>
      )}
    </section>
  );
}
