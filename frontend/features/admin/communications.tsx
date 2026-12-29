"use client";

import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  Inbox,
  Mail,
  MousePointerClick,
  PenLine,
  RefreshCw,
  Target,
  Users,
} from "lucide-react";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import { Help, panel as box, field, btn, primary } from "./communication-controls";
import { AutomationLibrary } from "./automation-library";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { usePageHeader } from "@/components/layout/header-context";
import { CARD } from "./analytics/ui";
import { AdminTabs } from "./shared/layout";
import { useMayAct } from "./shared/use-staff";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api/error-message";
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
function readable(value: string) {
  return value.charAt(0) + value.slice(1).toLowerCase().replaceAll("_", " ");
}

function date(s: string | null) {
  return s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
}
function explanation(e: unknown) {
  return getApiErrorCode(e)
    ? getApiErrorMessage(e)
    : "Could not complete this action. Check the details and permissions.";
}
function Composer({
  initial,
  close,
  done,
}: {
  initial: string;
  close: () => void;
  done: () => void;
}) {
  const [step, setStep] = useState(1);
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
  function goTo(next: number) {
    warn("");
    setStep(next);
  }
  async function submit() {
    if (state.isLoading) return;
    warn("");
    if (form.audience === "SELECTED" && people.length === 0) {
      warn("Find and add at least one recipient to continue.");
      return;
    }
    if (step === 1) return goTo(2);
    if (step === 2) {
      for (const [code, copy] of Object.entries(translations)) {
        if (copy.title.trim().length < 3 || copy.body.trim().length < 5) {
          choose(code);
          warn("Complete the " + languages[code] + " translation or use English fallback.");
          return;
        }
      }
      return goTo(3);
    }
    const save = step === 4;
    if (!save && preview) return goTo(4);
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
      else {
        show(res);
        goTo(4);
      }
    } catch (e) {
      warn(explanation(e));
    }
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">Compose notification</h1>
        <Help label="saving a notification">
          Preview the audience, then save a draft. Another staff member must approve it before
          publication. Bulk push notifications also require an accepted test.
        </Help>
      </div>
      <fieldset disabled={state.isLoading} className="min-w-0 space-y-4">
        <div className="flex items-center gap-4">
          <span className="shrink-0 font-medium text-blue-700" aria-live="polite">
            Step {step} of 4
          </span>
          <div className="flex flex-1 gap-1.5" aria-hidden>
            {[1, 2, 3, 4].map((number) => (
              <span
                key={number}
                className={
                  "h-1.5 flex-1 rounded-full " + (number <= step ? "bg-blue-600" : "bg-slate-200")
                }
              />
            ))}
          </div>
        </div>
        {step === 1 && (
          <section className={box + " grid gap-4 md:grid-cols-2"}>
            <h2 className="text-base font-medium tracking-tight md:col-span-2">Choose recipients</h2>
            <label className="flex min-w-0 flex-col gap-1.5 font-medium">
              Purpose
              <SelectDropdown
                ariaLabel="Purpose"
                value={form.purpose}
                options={[
                  { value: "SERVICE", label: "Service update" },
                  { value: "MARKETING", label: "Marketing · opt-in only" },
                ]}
                onChange={(purpose) =>
                  change({
                    purpose,
                    audience: "SELECTED",
                    destination: purpose === "MARKETING" ? "JOBS" : "INBOX",
                    inbox_only: false,
                  })
                }
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 font-medium">
              Audience
              <SelectDropdown
                ariaLabel="Audience"
                value={form.audience}
                options={[
                  "SELECTED",
                  "CANDIDATES",
                  ...(promo ? [] : ["EMPLOYERS", "COLLEGES", "STAFF"]),
                ].map((value) => ({
                  value,
                  label: value === "SELECTED" ? "Selected accounts" : "All " + value.toLowerCase(),
                }))}
                onChange={(audience) => change({ audience, destination: promo ? "JOBS" : "INBOX" })}
              />
            </label>
            {form.audience === "SELECTED" && (
              <div className="space-y-2 md:col-span-2">
                <p className="font-medium">Find and add recipients</p>
                <div className="flex gap-2">
                  <input
                    className={field}
                    value={q}
                    aria-label="Find recipient"
                    placeholder="Exact email or account ID"
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      if (q.trim().length >= 3 && !result.isFetching) void lookup(q.trim());
                    }}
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
                      warn("");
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
          </section>
        )}
        {step === 2 && (
          <section className={box + " grid gap-4 md:grid-cols-2"}>
            <h2 className="flex items-center gap-1 text-base font-medium tracking-tight md:col-span-2">
              Write your message
              <Help label="message translations">
                Add translations with the preview language selector. English is used when a
                translation is missing. Review each version before approval.
              </Help>
            </h2>
            <div className="space-y-4 [&_label]:flex [&_label]:flex-col [&_label]:gap-1.5 [&_label]:font-medium">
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
                Title in English · {form.title.length}/45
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
                Message in English · {form.body.length}/120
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
            <div className="min-w-0 space-y-3 rounded-xl bg-zinc-50 p-4 [&_label]:flex [&_label]:flex-col [&_label]:gap-1.5 [&_label]:font-medium">
              <label>
                Preview language
                <SelectDropdown
                  ariaLabel="Preview language"
                  value={language}
                  onChange={choose}
                  options={Object.entries(languages).map(([value, name]) => ({
                    value,
                    label: name + (translations[value] ? " · added" : ""),
                  }))}
                />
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
                  <button
                    className={btn}
                    type="button"
                    onClick={() => localize({ title: "", body: "" })}
                  >
                    Use English fallback
                  </button>
                </>
              )}
              {["iOS", "Android"].map((os) => (
                <div key={os}>
                  <p className="mb-1 text-xs text-[#52525b]">{os} preview</p>
                  <div
                    className={
                      os === "iOS" ? "rounded-2xl bg-white p-3" : "rounded-lg bg-white p-3"
                    }
                  >
                    <span className="text-xs text-blue-700">BharatPath · now</span>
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
          </section>
        )}
        {step === 3 && (
          <section
            className={
              box + " grid gap-4 md:grid-cols-2 [&_label]:space-y-1.5 [&_label]:font-medium"
            }
          >
            <h2 className="flex items-center gap-1 text-base font-medium tracking-tight md:col-span-2">
              Set delivery
              <Help label="delivery">
                Times use your local time zone. Leave the start time blank to send after
                publication. The expiry time sets the deadline for delivery.
              </Help>
            </h2>
            <label>
              Open when tapped
              <SelectDropdown
                ariaLabel="Open when tapped"
                value={form.destination}
                onChange={(destination) => change({ destination })}
                options={(promo
                  ? ["JOBS", "PROFILE", "INTERVIEWS", "COURSES"]
                  : form.audience === "SELECTED"
                    ? ["INBOX", "SUPPORT", "SUBSCRIPTION", "APPLICATIONS", "PROFILE", "INTERVIEWS"]
                    : ["INBOX"]
                ).map((value) => ({ value, label: readable(value) }))}
              />
            </label>
            <div className="self-center">
              {promo ? (
                "Push only for opted-in students. Quiet hours apply."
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
              Schedule for (optional, local time)
              <input
                type="datetime-local"
                className={field}
                value={form.scheduled_at}
                onChange={(e) => change({ scheduled_at: e.target.value })}
              />
            </label>
            <label>
              Expires at (local time)
              <input
                required
                type="datetime-local"
                className={field}
                value={form.expires_at}
                onChange={(e) => change({ expires_at: e.target.value })}
              />
            </label>
          </section>
        )}
        {step === 4 && preview && (
          <section className={box + " space-y-3"}>
            <h2 className="text-base font-medium tracking-tight">Review and save</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-1 rounded-xl bg-zinc-50 p-4">
                <p className="text-xs text-[#52525b]">{languages[language]} preview</p>
                <p className="break-words font-semibold">{variant.title || form.title}</p>
                <p className="break-words">{variant.body || form.body}</p>
              </div>
              <dl className="grid min-w-0 grid-cols-[auto_1fr] content-start gap-x-4 gap-y-2 text-sm [&_dt]:text-[#71717a]">
                <dt>Audience</dt>
                <dd className="break-words">
                  {form.audience === "SELECTED"
                    ? people.map((p) => p.label).join(", ")
                    : "All " + form.audience.toLowerCase()}
                </dd>
                <dt>Opens</dt>
                <dd>{readable(form.destination)}</dd>
                <dt>Delivery</dt>
                <dd>{promo ? "Push only" : form.inbox_only ? "Inbox only" : "Inbox and push"}</dd>
                <dt>Start</dt>
                <dd>{form.scheduled_at ? date(form.scheduled_at) : "After publication"}</dd>
                <dt>Expires</dt>
                <dd>{date(form.expires_at)}</dd>
              </dl>
            </div>
            <div role="status" className="space-y-1 rounded-xl bg-blue-50 p-4 md:col-span-2">
              <strong>
                {preview.selected} selected · {preview.eligible} eligible for push ·{" "}
                {preview.devices} registered devices
              </strong>
              <p>
                {Object.entries(preview.excluded)
                  .map(([k, v]) => k.replaceAll("_", " ") + " " + v)
                  .join(" · ")}
              </p>
              {preview.fallback > 0 && <p>English fallback for {preview.fallback} recipients.</p>}
              {!form.inbox_only && !preview.eligible && (
                <p className="font-medium text-amber-900">
                  No one is eligible for a push notification. Change the audience or delivery
                  settings.
                </p>
              )}
              <p>Saving creates a draft for review. Eligibility is checked again at delivery.</p>
            </div>
          </section>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            className={btn}
            onClick={() => (step === 1 ? close() : goTo(step - 1))}
          >
            <ArrowLeft size={16} aria-hidden /> Back
          </button>
          <button
            type="submit"
            className={primary}
            disabled={
              state.isLoading ||
              (step === 4 && (!preview || (!form.inbox_only && preview.eligible === 0)))
            }
          >
            {state.isLoading ? (
              step === 3 ? (
                "Checking audience…"
              ) : (
                "Saving…"
              )
            ) : step === 4 ? (
              "Save draft for approval"
            ) : (
              <>
                Next <ArrowRight size={16} aria-hidden />
              </>
            )}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function Report({ id }: { id: string }) {
  const [filters, set] = useState({ id, view: "ALL", q: "", offset: 0 });
  const [query, search] = useState("");
  const { currentData: data, isFetching, isError, refetch } = api.useRecipientReportQuery(filters);
  return (
    <div className="mt-4 space-y-3 border-t border-[#e7e7ea] pt-4">
      <h3 className="font-semibold">Recipient activity</h3>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          set({ ...filters, q: query, offset: 0 });
        }}
      >
        <SelectDropdown
          ariaLabel="Recipient activity"
          containerClassName="!w-full sm:!w-64"
          value={filters.view}
          onChange={(view) => set({ ...filters, view, offset: 0 })}
          options={Object.entries({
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
          }).map(([value, label]) => ({ value, label }))}
        />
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
                  <tr key={r.user_id} className="border-t border-[#e7e7ea]">
                    <td className="p-2">
                      {r.email || "Account"}
                      <div className="text-[#71717a]">{r.user_id}</div>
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
          {(filters.offset > 0 || data.total > 50) && (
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
          )}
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
  const [view, setView] = useState<"history" | "automations" | "reports">("history");
  const [writing, write] = useState(!!user);
  const [offset, page] = useState(0);
  const [selected, select] = useState("");
  const {
    currentData: items,
    isError,
    refetch,
    isFetching,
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
  const navigation = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <AdminTabs
        label="Communications"
        tabs={[
          { key: "history", label: "History" },
          { key: "automations", label: "Automations" },
          { key: "reports", label: "Reports" },
        ] as const}
        active={view}
        onChange={setView}
        className="min-w-0 flex-1"
      />
      {compose && (
        <button className={primary + " w-full sm:w-auto"} onClick={() => write(true)}>
          <PenLine size={16} aria-hidden /> Compose notification
        </button>
      )}
    </div>
  );
  const layout = "w-full min-w-0 space-y-5 pb-16 text-sm text-[#18181b]";
  if (writing && compose)
    return (
      <main className={layout}>
        <Composer
          initial={user}
          close={() => write(false)}
          done={() => {
            write(false);
            setView("history");
            page(0);
            select("");
            notify("Draft saved. Open it below to check the next step.");
            if (!offset) void refetch();
          }}
        />
      </main>
    );
  if (view === "automations") return <AutomationLibrary navigation={navigation} />;
  if (view === "reports")
    return (
      <main className={layout}>
        {navigation}
        <Outcomes />
      </main>
    );
  return (
    <main className={layout}>
      {navigation}
      {message && (
        <p className="rounded-xl bg-blue-50 p-3 text-blue-900" role="status">
          {message}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1 text-base font-medium tracking-tight">
          Notification history
          <Help label="notification history">
            Open a notification to review its message, manage delivery or check recipient activity.
            An inbox display means at least half the message was visible for one second. An open
            requires an authenticated inbox open or a push tap. A receipt alone does not confirm
            that someone saw the alert. Marking all as read never counts as an open.
          </Help>
        </h2>
        <button className={btn} disabled={isFetching} onClick={() => void refetch()}>
          <RefreshCw size={15} aria-hidden /> Refresh
        </button>
      </div>
      {!items && isFetching && <p role="status">Loading notifications…</p>}
      {isError && <p role="alert">Could not load notifications. Try refreshing.</p>}
      {items?.length === 0 && (
        <div className={box + " flex flex-col items-center gap-2 !py-14 text-center"}>
          <span className="mb-2 grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-700">
            <Inbox size={24} />
          </span>
          <h3 className="text-base font-medium tracking-tight">
            {offset ? "No older notifications" : "No notifications yet"}
          </h3>
          {!offset && (
            <p className="max-w-md leading-6 text-[#52525b]">
              {compose
                ? "Choose Compose notification to write a message and preview who will receive it."
                : "Drafts and sent notifications will appear here."}
            </p>
          )}
        </div>
      )}
      {items?.map((c) => (
        <section key={c.id} className={box}>
          <button
            className="flex w-full flex-wrap items-center justify-between gap-3 text-left"
            onClick={() => {
              setTestLocale("en");
              test("");
              select(selected === c.id ? "" : c.id);
            }}
            aria-expanded={selected === c.id}
          >
            <span>
              <span className="text-xs font-semibold text-blue-700">
                {readable(c.status)} · {readable(c.purpose)}
              </span>
              <span className="mt-1 block text-base font-medium tracking-tight">{c.title}</span>
              <span className="text-xs text-[#52525b]">
                {readable(c.audience)} · {date(c.scheduled_at)}
              </span>
            </span>
            <span className="flex items-center gap-3 text-[13px] text-[#52525b]">
              {c.total} selected · {c.opened} opened · {c.taps} taps
              <ChevronDown size={17} className={selected === c.id ? "rotate-180" : ""} />
            </span>
          </button>
          {selected === c.id && (
            <div className="mt-4 space-y-4">
              <p className="rounded-xl bg-zinc-50 p-4">{c.body}</p>
              {Object.entries(c.translations).map(([lang, variant]) => (
                <div className="rounded-lg border border-[#e7e7ea] p-3" key={lang}>
                  <strong>
                    {languages[lang]} · {variant.title}
                  </strong>
                  <p>{variant.body}</p>
                </div>
              ))}
              {c.languages.map((variant) => (
                <p key={variant.copy_locale} className="text-xs text-[#52525b]">
                  {languages[variant.copy_locale]} · {variant.selected} selected ·{" "}
                  {variant.accepted} accepted · {variant.opened} opens · {variant.taps} taps
                  {c.purpose === "MARKETING" && ` · ${variant.converted} conversions`}
                </p>
              ))}
              <p>
                Opens {readable(c.destination)} · Expires {date(c.expires_at)} · {c.reason}
              </p>
              <details className="break-words text-xs text-[#52525b]">
                <summary className="font-medium">Approval and test history</summary>
                Author {c.author_id} · Approver {c.approved_by || "Pending"} · Publisher{" "}
                {c.published_by || "Pending"} · Test accepted {date(c.tested_at)}
              </details>
              {c.status === "DRAFT" && (
                <p className="rounded-xl bg-blue-50 p-3 text-blue-900">
                  {c.total > 1 && !c.tested_at
                    ? "For bulk push, send a test to an approved internal account first. "
                    : ""}
                  A different staff member must approve this draft before publication.
                </p>
              )}
              {c.status === "APPROVED" && (
                <p className="font-medium">Approved. Publish to schedule delivery.</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {compose && c.status === "DRAFT" && (
                  <SelectDropdown
                    ariaLabel="Test language"
                    containerClassName="!w-48"
                    value={testLocale}
                    onChange={setTestLocale}
                    options={["en", ...Object.keys(c.translations)].map((value) => ({
                      value,
                      label: languages[value],
                    }))}
                  />
                )}
                {compose && c.status === "DRAFT" && (
                  <input
                    aria-label="Internal test account ID"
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
                        {a === "test" ? "Send test" : a}
                      </button>
                    ),
                )}
              </div>
              <details className="space-y-3 border-t border-[#e7e7ea] pt-4">
                <summary className="font-semibold">Delivery and engagement</summary>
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
                    <div key={k} className="rounded-lg border border-[#e7e7ea] p-3">
                      <div className="text-xs text-[#52525b]">{k}</div>
                      <strong className="text-xl tabular-nums">{v}</strong>
                    </div>
                  ))}
                </div>
              </details>
              {report && <Report id={c.id} />}
            </div>
          )}
        </section>
      ))}
      {(offset > 0 || items?.length === 30) && (
        <div className="flex gap-2">
          <button className={btn} disabled={!offset} onClick={() => page(offset - 30)}>
            Newer
          </button>
          <button className={btn} disabled={items?.length !== 30} onClick={() => page(offset + 30)}>
            Older
          </button>
        </div>
      )}
    </main>
  );
}

function percent(n: number, total: number) {
  return total ? ((100 * n) / total).toFixed(1) + "%" : "—";
}

function ReportBar({ value, total, color }: { value?: number; total: number; color: string }) {
  return (
    <div aria-hidden className="h-2 overflow-hidden rounded-full bg-slate-100">
      <div
        className={"h-full rounded-full " + color}
        style={{ width: total && value ? Math.min(100, (100 * value) / total) + "%" : "0%" }}
      />
    </div>
  );
}

export function Outcomes() {
  const [days, setDays] = useState(28);
  const { currentData: data, isError, isFetching, refetch } = api.useOutcomesQuery(days);
  const treatment = data?.cohorts.find((group) => group.arm === "treatment");
  const control = data?.cohorts.find((group) => group.arm === "holdout");
  const mail = data?.mail;
  const totals = data?.routes.reduce(
    (sum, row) => ({
      released: sum.released + row.opportunities,
      accepted: sum.accepted + row.accepted,
      taps: sum.taps + row.taps,
      converted: sum.converted + row.converted,
    }),
    { released: 0, accepted: 0, taps: 0, converted: 0 },
  );
  const released = totals?.released ?? 0;
  const card = box + " space-y-4";
  const heading = "flex items-center gap-1 text-base font-medium tracking-tight";
  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Notification performance</h2>
        <div className="flex flex-wrap gap-2">
          <SelectDropdown
            ariaLabel="Reporting period"
            containerClassName="!w-44"
            value={String(days)}
            onChange={(value) => setDays(Number(value))}
            options={[7, 28, 90].map((n) => ({ value: String(n), label: "Last " + n + " days" }))}
          />
          <button
            type="button"
            className={btn}
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            <RefreshCw size={15} aria-hidden /> Refresh
          </button>
        </div>
      </div>

      {isError && (
        <p role="alert" className="text-red-700">
          Could not load the report. Try refreshing.
        </p>
      )}
      {isFetching && (
        <span className="sr-only" role="status">
          Updating report…
        </span>
      )}
      {!data && isFetching && (
        <div aria-hidden className="grid gap-4 motion-safe:animate-pulse lg:grid-cols-2">
          {[4, 2, 3].map((rows) => (
            <div key={rows} className={card + (rows === 4 ? " lg:col-span-2" : "")}>
              <div className="h-5 w-44 rounded bg-slate-100" />
              {Array.from({ length: rows }, (_, i) => (
                <div
                  key={i}
                  className="h-4 rounded bg-slate-100"
                  style={{ width: 100 - i * 15 + "%" }}
                />
              ))}
            </div>
          ))}
        </div>
      )}
      {data && totals && (
        <>
          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={heading}>
                Marketing conversions
                <Help label="marketing conversions">
                  Bars show counts relative to released notifications. Accepted means the push
                  provider accepted the request. Each notification can convert once after a matching
                  tap within 48 hours. Recent sends may still convert. Repeat sends count
                  acceptances after the first per person. Opt-outs count withdrawals within 48 hours
                  of the latest accepted promotion. These figures cannot establish cause and effect.
                </Help>
              </h3>
              <span className="text-sm text-[#52525b]">
                Conversion per tap{" "}
                <strong className="ml-1 text-blue-700">
                  {percent(totals.converted, totals.taps)}
                </strong>
              </span>
            </div>
            <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {(
                [
                  ["Released", totals.released, Bell, "bg-blue-600"],
                  ["Accepted", totals.accepted, CheckCircle2, "bg-blue-500"],
                  ["Tapped", totals.taps, MousePointerClick, "bg-sky-600"],
                  ["Converted", totals.converted, Target, "bg-teal-600"],
                ] as const
              ).map(([label, count, Icon, color]) => (
                <li key={label} className={CARD + " flex min-w-0 flex-col gap-2 p-4 sm:p-5"}>
                  <span className="flex items-center justify-between gap-2 text-[13px] text-[#52525b]">
                    {label}
                    <Icon size={16} aria-hidden className="text-[#71717a]" />
                  </span>
                  <span className="text-[28px] font-medium leading-9 tracking-tight text-[#18181b] tabular-nums">
                    {count.toLocaleString("en-IN")}
                  </span>
                  <ReportBar value={count} total={released} color={color} />
                </li>
              ))}
            </ol>
            {!data.routes.length && (
              <p className="border-t border-slate-100 pt-3 text-[#52525b]">
                No marketing notifications were released in this period. Try a longer reporting
                period.
              </p>
            )}
          </section>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className={card}>
              <h3 className={heading}>
                <Users className="mr-1 text-blue-700" size={18} aria-hidden />
                Activity within 48 hours
                <Help label="comparison groups">
                  Compare the share of accounts that took a qualifying action with marketing enabled
                  or withheld. Each eligible account counts once after its first automated slot in
                  this period. Activity counts even without a tap. Both groups need a complete
                  48-hour window.
                </Help>
              </h3>
              {(
                [
                  ["Marketing enabled", treatment, "bg-blue-600"],
                  ["Marketing withheld", control, "bg-zinc-500"],
                ] as const
              ).map(([label, group, color]) => (
                <div key={label} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-medium">{label}</span>
                    <span className="tabular-nums text-[#52525b]">
                      {group?.accounts ? group.acted + " of " + group.accounts + " active · " : ""}
                      <strong>{percent(group?.acted ?? 0, group?.accounts ?? 0)}</strong>
                    </span>
                  </div>
                  <ReportBar value={group?.acted} total={group?.accounts ?? 0} color={color} />
                </div>
              ))}
              {treatment?.accounts && control?.accounts ? (
                <p className="border-t border-slate-100 pt-3 font-medium">
                  Observed difference ·{" "}
                  {(
                    100 *
                    (treatment.acted / treatment.accounts - control.acted / control.accounts)
                  ).toFixed(2)}{" "}
                  percentage points
                </p>
              ) : (
                <p className="border-t border-slate-100 pt-3 text-[#52525b]">
                  A comparison appears once both groups have accounts with a full 48 hours of
                  tracking.
                </p>
              )}
            </section>
            {mail && (
              <section className={card}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className={heading}>
                    <Mail className="mr-1 text-blue-700" size={18} aria-hidden />
                    Email delivery
                    <Help label="email delivery">
                      Product emails only. Accepted means the email provider took the message for
                      delivery. Delivery and bounce counts depend on feedback from the provider.
                      Blocked emails are excluded from accepted sends.
                    </Help>
                  </h3>
                  <span
                    className={
                      "rounded-lg px-2.5 py-1 text-xs font-medium " +
                      (mail.configured ? "bg-teal-50 text-teal-800" : "bg-amber-50 text-amber-900")
                    }
                  >
                    {mail.configured ? "Feedback configured" : "Feedback not configured"}
                  </span>
                </div>
                {(
                  [
                    ["Accepted by provider", mail.accepted, "bg-blue-600"],
                    [
                      "Delivered",
                      mail.configured || mail.delivered ? mail.delivered : undefined,
                      "bg-teal-600",
                    ],
                    [
                      "Bounced",
                      mail.configured || mail.permanent || mail.transient
                        ? mail.permanent + mail.transient
                        : undefined,
                      "bg-amber-500",
                    ],
                  ] as const
                ).map(([label, value, color]) => (
                  <div key={label} className="space-y-2">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium">{label}</span>
                      <strong className="tabular-nums">{value ?? "—"}</strong>
                    </div>
                    <ReportBar value={value} total={mail.accepted} color={color} />
                  </div>
                ))}
                {!mail.configured && (
                  <p className="text-sm text-[#52525b]">
                    Enable email feedback to track deliveries and bounces.
                  </p>
                )}
                {mail.debit_failures + mail.debit_blocked > 0 && (
                  <p className="text-red-800">
                    {mail.debit_failures} failed and {mail.debit_blocked} blocked pre-debit emails
                    need reconciliation.
                  </p>
                )}
                <details className="border-t border-slate-100 pt-3">
                  <summary className="font-medium text-blue-700">
                    Email details
                    <span className="ml-2 text-xs text-[#52525b]">
                      {mail.permanent} permanent bounces · {mail.complaints} complaints
                    </span>
                  </summary>
                  <dl className="my-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {Object.entries({
                      "Permanent bounces": mail.permanent,
                      "Temporary bounces": mail.transient,
                      Undetermined: mail.undetermined,
                      Complaints: mail.complaints,
                      "No feedback": mail.unknown,
                      "Blocked before sending": mail.suppressed,
                    }).map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-xs text-[#52525b]">{label}</dt>
                        <dd className="font-semibold">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-xs text-[#52525b]">
                    Last feedback · {date(mail.last_feedback)}
                  </p>
                </details>
              </section>
            )}
          </div>
          {data.routes.length > 0 && (
            <details className={card}>
              <summary className="font-semibold">Breakdown by source, message and language</summary>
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
                        className="border-t border-[#e7e7ea]"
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
            </details>
          )}
        </>
      )}
    </section>
  );
}
