"use client";

/**
 * Candidate insights, a tab of Settings since 2026-11-30 (it was its own
 * sidebar tab, "Insights Config", showing the backend's keys). The same
 * document is saved; only how it reads changed:
 *
 * - every key has a plain name and one line on what the candidate sees;
 * - a rule's weight is shown as its share of profile strength, computed
 *   the way `profile_insights.domain.strength` computes it (enabled rules,
 *   suggestions-only rules left out unless they are all that is on);
 * - order is moved with arrows rather than typed.
 */

import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, Search, FileText, MousePointerClick, Gauge } from "lucide-react";

import { Button, ErrorState } from "@/components/ui";
import { DataTable } from "@/components/ui/table";
import { CARD } from "@/features/admin/analytics/ui";
import { formatAdminDateTime } from "@/features/admin/shared/layout";
import { getApiErrorMessage } from "@/lib/api/error-message";
import {
  useInsightConfigQuery,
  useInsightVolumesQuery,
  useSaveInsightConfigMutation,
  type InsightsConfig,
} from "@/features/student/insights/api";

type Rule = InsightsConfig["rules"][number];

const icons: Record<string, typeof Eye> = {
  views: Eye,
  search: Search,
  applications: FileText,
  actions: MousePointerClick,
  strength: Gauge,
};

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <span className="relative inline-flex h-8 w-10 shrink-0 items-center">
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
      />
      <span className="h-6 w-10 rounded-full bg-slate-300 transition-colors peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400 peer-focus-visible:ring-offset-2" />
      <span className="absolute left-1 size-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
    </span>
  );
}

const input =
  "h-10 min-w-0 w-full rounded-xl border border-[#e7e7ea] bg-white px-3 text-sm font-normal text-[#18181b] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";
const card = `${CARD} space-y-4 p-5 sm:p-6`;

/** The five switches in `metrics`, in the order the candidate sees them. */
const SECTIONS: Record<string, { label: string; detail: string }> = {
  views: { label: "Profile views", detail: "How many times employers opened their profile." },
  search: {
    label: "Search appearances",
    detail: "How often they came up when employers searched.",
  },
  applications: {
    label: "Application views",
    detail: "Whether employers have opened their applications.",
  },
  actions: {
    label: "Employer actions",
    detail: "Downloads, saves, shortlists, invitations, messages and contact views.",
  },
  strength: {
    label: "Profile strength",
    detail: "A percentage, with the next steps to complete their profile.",
  },
};

/** What each rule checks on the candidate's profile. */
const RULE_FIELDS: Record<string, string> = {
  full_name: "Name",
  current_city: "Current city",
  headline: "Profile headline",
  key_skills: "Skills",
  highest_qualification: "Highest qualification",
  institution: "Institute",
  work_status: "Work status",
  company_name: "Employment details",
  resume: "Resume",
  photo: "Profile photo",
};

/** Held equal to `profile_insights.domain.OPTIONAL_RULE_KEYS`. */
const SUGGESTION_ONLY = new Set(["headline", "photo"]);

/** The tracked events, `profile_insights.domain.METRICS`. */
const EVENTS: Record<string, string> = {
  PROFILE_VIEW: "Profile opened",
  SEARCH_APPEARANCE: "Shown in a search",
  APPLICATION_VIEW: "Application opened",
  CV_DOWNLOAD: "CV downloaded",
  SAVED: "Saved by an employer",
  SHORTLISTED: "Shortlisted",
  INVITED: "Invited to apply",
  MESSAGE_SENT: "Message sent",
  EMAIL_OPENED: "Email address opened",
  CALL_OPENED: "Phone number opened",
};

const fieldName = (key: string) => RULE_FIELDS[key] ?? key.replace(/_/g, " ");

function sharesOf(rules: readonly Rule[]): Map<string, number> {
  const on = rules.filter((rule) => rule.enabled);
  const counted = on.filter((rule) => !SUGGESTION_ONLY.has(rule.key));
  const base = counted.length ? counted : on;
  const total = base.reduce((sum, rule) => sum + rule.weight, 0);
  return new Map(
    base.map((rule) => [rule.key, total ? Math.round((100 * rule.weight) / total) : 0]),
  );
}

function ConfigEditor({ config }: { readonly config: InsightsConfig }) {
  const [draft, setDraft] = useState<InsightsConfig>(() => ({
    ...config,
    rules: [...config.rules].sort((a, b) => a.order - b.order),
  }));
  const [save, saving] = useSaveInsightConfigMutation();
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const shares = sharesOf(draft.rules);
  const keys = Object.keys(SECTIONS).filter((key) => key in draft.metrics);

  const updateRule = (index: number, change: Partial<Rule>) =>
    setDraft({
      ...draft,
      rules: draft.rules.map((rule, i) => (i === index ? { ...rule, ...change } : rule)),
    });

  const move = (index: number, by: -1 | 1) => {
    const rules = [...draft.rules];
    const [rule] = rules.splice(index, 1);
    rules.splice(index + by, 0, rule);
    setDraft({ ...draft, rules: rules.map((item, order) => ({ ...item, order })) });
  };

  return (
    <form
      className="space-y-5"
      onSubmit={async (event) => {
        event.preventDefault();
        setNotice(null);
        try {
          await save(draft).unwrap();
          setNotice({
            ok: true,
            text: "Saved. Changes apply the next time candidates open Insights.",
          });
        } catch (failure) {
          setNotice({
            ok: false,
            text: getApiErrorMessage(
              failure,
              "The changes could not be saved. Reload the page and try again.",
            ),
          });
        }
      }}
    >
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,1fr)]">
        <section className={CARD + " overflow-hidden"}>
          <div className="flex items-center justify-between gap-3 px-5 py-4">
            <h2 className="text-base font-medium tracking-tight text-[#18181b]">
              Visible sections
            </h2>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
              {keys.filter((key) => draft.metrics[key]).length} of {keys.length} on
            </span>
          </div>
          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {keys.map((key) => {
              const Icon = icons[key];
              return (
                <label
                  key={key}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-50 sm:px-5"
                >
                  <span
                    className={
                      draft.metrics[key]
                        ? "rounded-xl bg-blue-50 p-2 text-blue-700"
                        : "rounded-xl bg-slate-100 p-2 text-[#71717a]"
                    }
                  >
                    <Icon size={17} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block font-semibold text-[#18181b]">
                      {SECTIONS[key].label}
                    </span>
                    <span className="block text-[13px] leading-5 text-[#71717a]">
                      {SECTIONS[key].detail}
                    </span>
                  </span>
                  <Switch
                    label={SECTIONS[key].label}
                    checked={draft.metrics[key]}
                    onChange={(checked) =>
                      setDraft({ ...draft, metrics: { ...draft.metrics, [key]: checked } })
                    }
                  />
                </label>
              );
            })}
          </div>
        </section>
        <section className={card}>
          <h2 className="text-base font-medium tracking-tight text-[#18181b]">
            Who sees Insights?
          </h2>
          <div className="rounded-xl border border-[#ededf0] bg-[#fafafa] p-4">
            <p className="text-[28px] font-medium tracking-tight text-[#18181b]">
              {draft.rollout_percent}%
            </p>
            <p className="mt-1 text-[13px] text-[#71717a]">
              {!keys.some((key) => draft.metrics[key])
                ? "All sections are hidden"
                : draft.rollout_percent === 100
                  ? "All candidates"
                  : draft.rollout_percent === 0
                    ? "Hidden for everyone"
                    : "of candidates have access"}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <input
              aria-label="Candidate access percentage"
              type="range"
              min={0}
              max={100}
              value={draft.rollout_percent}
              onChange={(event) =>
                setDraft({ ...draft, rollout_percent: Number(event.target.value) })
              }
              className="h-6 min-w-0 flex-1 accent-blue-600"
            />
            <div className="relative w-24">
              <input
                aria-label="Percentage of candidates"
                type="number"
                min={0}
                max={100}
                required
                value={draft.rollout_percent}
                onChange={(event) =>
                  setDraft({ ...draft, rollout_percent: Number(event.target.value) })
                }
                className={input + " pr-7"}
              />
              <span className="pointer-events-none absolute right-3 top-2.5 text-sm text-[#71717a]">
                %
              </span>
            </div>
          </div>
          <p className="text-xs leading-5 text-[#52525b]">
            Choose the percentage of candidates who can open Insights. Hidden sections still collect
            activity.
          </p>
        </section>
      </div>

      <section className={card}>
        <div>
          <h2 className="text-base font-medium text-[#18181b]">Profile strength</h2>
          <p className="mt-1 text-sm text-[#52525b]">
            Use the arrows to reorder suggestions. Higher weights give steps a larger share of the
            score.
          </p>
          <details className="mt-2 text-xs leading-5 text-[#52525b]">
            <summary className="font-semibold text-blue-700">How scoring works</summary>
            <p className="mt-1">
              Enabled steps share 100% of the score. Suggestions count only when all scored steps
              are off. Candidates with no work experience skip employment details.
            </p>
          </details>
        </div>
        <ol className="grid gap-3 xl:grid-cols-2">
          {draft.rules.map((rule, index) => {
            const share = shares.get(rule.key);
            return (
              <li
                key={rule.key}
                className="min-w-0 rounded-xl border border-[#e7e7ea] bg-[#fafafa] p-4"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs font-semibold text-[#8a93a3]">{index + 1}</span>
                  <span className="font-semibold text-[#18181b]">{fieldName(rule.key)}</span>
                  <span className="text-xs text-[#71717a]">
                    {!rule.enabled
                      ? "Off"
                      : share === undefined
                        ? "Suggestion only"
                        : `${share}% of score`}
                  </span>
                  <span className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Move ${fieldName(rule.key)} up`}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                      className="rounded p-1 text-[#687182] hover:bg-[#f5f6f8] disabled:opacity-30"
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${fieldName(rule.key)} down`}
                      disabled={index === draft.rules.length - 1}
                      onClick={() => move(index, 1)}
                      className="rounded p-1 text-[#687182] hover:bg-[#f5f6f8] disabled:opacity-30"
                    >
                      <ArrowDown size={15} />
                    </button>
                    <Switch
                      label={fieldName(rule.key)}
                      checked={rule.enabled}
                      onChange={(enabled) => updateRule(index, { enabled })}
                    />
                  </span>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]">
                  <label className="text-sm">
                    Candidate prompt
                    <input
                      required
                      maxLength={100}
                      value={rule.label}
                      onChange={(event) => updateRule(index, { label: event.target.value })}
                      className={`${input} mt-1`}
                    />
                  </label>
                  <label className="text-sm sm:col-span-2 sm:row-start-2">
                    Why it helps
                    <input
                      required
                      maxLength={300}
                      value={rule.benefit}
                      onChange={(event) => updateRule(index, { benefit: event.target.value })}
                      className={`${input} mt-1`}
                    />
                  </label>
                  <label className="text-sm">
                    Weight
                    <input
                      type="number"
                      required
                      min={1}
                      max={100}
                      value={rule.weight}
                      onChange={(event) =>
                        updateRule(index, { weight: Number(event.target.value) })
                      }
                      className={`${input} mt-1`}
                    />
                  </label>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <div
        className={CARD + " sticky bottom-2 z-20 flex flex-wrap items-center gap-3 p-3 shadow-sm"}
      >
        <Button type="submit" disabled={saving.isLoading}>
          {saving.isLoading ? "Saving…" : "Save changes"}
        </Button>
        {notice &&
          (notice.ok ? (
            <p role="status" className="text-sm text-[#267044]">
              {notice.text}
            </p>
          ) : (
            <ErrorState message={notice.text} />
          ))}
      </div>
    </form>
  );
}

/** The Candidate insights tab of Settings. */
export function InsightsConfigPanel() {
  const config = useInsightConfigQuery();
  const volumes = useInsightVolumesQuery(undefined, { pollingInterval: 60000 });
  const events = [...(volumes.data?.events ?? [])].sort(
    (a, b) => Object.keys(EVENTS).indexOf(a.metric) - Object.keys(EVENTS).indexOf(b.metric),
  );

  return (
    <div className="mt-5 min-w-0 space-y-5 pb-4">
      {config.isLoading && (
        <p role="status" className="text-sm text-[#71717a]">
          Loading…
        </p>
      )}
      {config.isError && (
        <ErrorState
          error={config.error}
          fallback="The settings could not be loaded."
          onRetry={() => void config.refetch()}
        />
      )}
      {config.data && <ConfigEditor key={config.data.version} config={config.data} />}

      <details className={card}>
        <summary className="font-semibold text-[#18181b]">Activity totals</summary>
        <p className="text-sm text-[#52525b]">
          Pending actions are added to the totals every minute.
        </p>
        {volumes.isError ? (
          <ErrorState
            error={volumes.error}
            fallback="The counts could not be loaded."
            onRetry={() => void volumes.refetch()}
          />
        ) : (
          <DataTable
            hidePagination
            data={events}
            keyExtractor={(event) => event.metric}
            isLoading={volumes.isLoading}
            emptyTitle="Nothing counted yet"
            columns={[
              {
                id: "what",
                header: "What happened",
                cell: (event) => EVENTS[event.metric] ?? event.metric,
              },
              {
                id: "counted",
                header: "Counted",
                cell: (event) => event.retained.toLocaleString("en-IN"),
              },
              {
                id: "waiting",
                header: "Pending",
                cell: (event) => event.pending.toLocaleString("en-IN"),
              },
            ]}
          />
        )}
        <p className="text-xs text-[#71717a]">
          Last updated{" "}
          {volumes.data?.aggregated_at ? formatAdminDateTime(volumes.data.aggregated_at) : "—"}
        </p>
      </details>
    </div>
  );
}
