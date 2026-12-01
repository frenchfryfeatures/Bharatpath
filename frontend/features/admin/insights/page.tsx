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
import { ArrowDown, ArrowUp } from "lucide-react";

import { Button, ErrorState } from "@/components/ui";
import { DataTable } from "@/components/ui/table";
import { ADMIN_STYLE, formatAdminDateTime } from "@/features/admin/shared/layout";
import { getApiErrorMessage } from "@/lib/api/error-message";
import {
  useInsightConfigQuery,
  useInsightVolumesQuery,
  useSaveInsightConfigMutation,
  type InsightsConfig,
} from "@/features/student/insights/api";

type Rule = InsightsConfig["rules"][number];

const input = ADMIN_STYLE.input;
const card = `${ADMIN_STYLE.card} space-y-4 p-5`;

/** The five switches in `metrics`, in the order the candidate sees them. */
const SECTIONS: Record<string, { label: string; detail: string }> = {
  views: { label: "Profile views", detail: "How many times employers opened their profile." },
  search: { label: "Search appearances", detail: "How often they came up when employers searched." },
  applications: { label: "Application views", detail: "Whether employers have opened their applications." },
  actions: {
    label: "Employer actions",
    detail: "CV downloads, saves, shortlists, invitations, messages, and opened email addresses or phone numbers.",
  },
  strength: { label: "Profile strength", detail: "A percentage, with the next steps to complete their profile." },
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
  return new Map(base.map((rule) => [rule.key, total ? Math.round((100 * rule.weight) / total) : 0]));
}

function ConfigEditor({ config }: { readonly config: InsightsConfig }) {
  const [draft, setDraft] = useState<InsightsConfig>(() => ({
    ...config,
    rules: [...config.rules].sort((a, b) => a.order - b.order),
  }));
  const [save, saving] = useSaveInsightConfigMutation();
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const shares = sharesOf(draft.rules);

  const updateRule = (index: number, change: Partial<Rule>) =>
    setDraft({ ...draft, rules: draft.rules.map((rule, i) => (i === index ? { ...rule, ...change } : rule)) });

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
          setNotice({ ok: true, text: "Saved. Candidates see the change from their next visit." });
        } catch (failure) {
          setNotice({ ok: false, text: getApiErrorMessage(failure, "The changes could not be saved. Reload the page and try again.") });
        }
      }}
    >
      <section className={card}>
        <div>
          <h2 className="text-[15px] font-semibold text-[#172033]">What candidates see</h2>
          <p className="mt-1 text-sm text-[#5F6B80]">
            The Insights screen in the candidate app. Switching a section off hides it; the activity behind it is
            still counted.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.keys(SECTIONS)
            .filter((key) => key in draft.metrics)
            .map((key) => (
              <label key={key} className="flex items-start gap-3 rounded-lg border border-[#e9ebef] p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={draft.metrics[key]}
                  onChange={(event) => setDraft({ ...draft, metrics: { ...draft.metrics, [key]: event.target.checked } })}
                />
                <span>
                  <span className="block font-semibold text-[#172033]">{SECTIONS[key].label}</span>
                  <span className="text-[#5F6B80]">{SECTIONS[key].detail}</span>
                </span>
              </label>
            ))}
        </div>
        <label className="block max-w-sm text-sm">
          <span className="font-semibold text-[#172033]">Share of candidates who see Insights</span>
          <span className="mt-0.5 block text-[#5F6B80]">100% is everyone. Lower it to try a change on some candidates first.</span>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={100}
              required
              value={draft.rollout_percent}
              onChange={(event) => setDraft({ ...draft, rollout_percent: Number(event.target.value) })}
              className={`${input} max-w-28`}
            />
            <span className="text-[#5F6B80]">%</span>
          </div>
        </label>
      </section>

      <section className={card}>
        <div>
          <h2 className="text-[15px] font-semibold text-[#172033]">Profile strength</h2>
          <p className="mt-1 text-sm text-[#5F6B80]">
            Each step checks one part of the profile. A step&apos;s weight decides how much of the 100% it is worth;
            missing steps are suggested to the candidate in this order. Employment details are skipped for freshers.
            Describe the benefit plainly and never promise a result.
          </p>
        </div>
        <ol className="space-y-3">
          {draft.rules.map((rule, index) => {
            const share = shares.get(rule.key);
            return (
              <li key={rule.key} className="rounded-lg border border-[#e9ebef] p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs font-semibold text-[#8a93a3]">{index + 1}</span>
                  <span className="font-semibold text-[#172033]">{fieldName(rule.key)}</span>
                  <span className="text-xs text-[#5F6B80]">
                    {!rule.enabled
                      ? "Off"
                      : share === undefined
                        ? "Suggestion only, not part of the percentage"
                        : `Worth ${share}% of profile strength`}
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
                    <label className="ml-2 flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={rule.enabled} onChange={(event) => updateRule(index, { enabled: event.target.checked })} />
                      On
                    </label>
                  </span>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_8rem]">
                  <label className="text-sm">
                    What the candidate is asked to do
                    <input
                      required
                      maxLength={100}
                      value={rule.label}
                      onChange={(event) => updateRule(index, { label: event.target.value })}
                      className={`${input} mt-1`}
                    />
                  </label>
                  <label className="text-sm">
                    Why it helps them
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
                      onChange={(event) => updateRule(index, { weight: Number(event.target.value) })}
                      className={`${input} mt-1`}
                    />
                  </label>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={saving.isLoading}>
          {saving.isLoading ? "Saving…" : "Save changes"}
        </Button>
        {notice && (
          notice.ok ? (
            <p role="status" className="text-sm text-[#267044]">{notice.text}</p>
          ) : (
            <ErrorState message={notice.text} />
          )
        )}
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
    <div className="mt-4 max-w-[960px] space-y-5">
      {config.isLoading && <p role="status" className="text-sm text-[#5F6B80]">Loading…</p>}
      {config.isError && (
        <ErrorState error={config.error} fallback="The settings could not be loaded." onRetry={() => void config.refetch()} />
      )}
      {config.data && <ConfigEditor key={config.data.version} config={config.data} />}

      <section className={card}>
        <div>
          <h2 className="text-[15px] font-semibold text-[#172033]">Activity counted so far</h2>
          <p className="mt-1 text-sm text-[#5F6B80]">
            Every employer action that feeds a candidate&apos;s Insights. &ldquo;Waiting&rdquo; is activity not yet
            added to their totals; it is added every minute. Which employer did it is never shown.
          </p>
        </div>
        {volumes.isError ? (
          <ErrorState error={volumes.error} fallback="The counts could not be loaded." onRetry={() => void volumes.refetch()} />
        ) : (
          <DataTable
            hidePagination
            data={events}
            keyExtractor={(event) => event.metric}
            isLoading={volumes.isLoading}
            emptyTitle="Nothing counted yet"
            columns={[
              { id: "what", header: "What happened", cell: (event) => EVENTS[event.metric] ?? event.metric },
              { id: "counted", header: "Counted", cell: (event) => event.retained.toLocaleString("en-IN") },
              { id: "waiting", header: "Waiting", cell: (event) => event.pending.toLocaleString("en-IN") },
            ]}
          />
        )}
        <p className="text-xs text-[#5F6B80]">
          Last added up:{" "}
          {volumes.data?.aggregated_at ? formatAdminDateTime(volumes.data.aggregated_at) : "not yet"}. Each
          event is kept for 365 days; after that only totals with no names remain.
        </p>
      </section>
    </div>
  );
}
