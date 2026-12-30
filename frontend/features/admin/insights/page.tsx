"use client";

/** Section visibility for every candidate on web and mobile. */

import { useState } from "react";
import { Eye, Search, FileText, MousePointerClick, Gauge } from "lucide-react";

import { Button, ErrorState } from "@/components/ui";
import { DataTable } from "@/components/ui/table";
import { CARD, Chip } from "@/features/admin/analytics/ui";
import { formatAdminDateTime } from "@/features/admin/shared/layout";
import { getApiErrorMessage } from "@/lib/api/error-message";
import {
  useInsightConfigQuery,
  useInsightVolumesQuery,
  useSaveInsightConfigMutation,
  type InsightsConfig,
} from "@/features/student/insights/api";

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

const card = `${CARD} space-y-4 p-5 sm:p-6`;

/** The five switches in `metrics`, in the order the candidate sees them. */
const SECTIONS: Record<string, { label: string; detail: string }> = {
  views: { label: "Profile views", detail: "Profile opens, counted once per recruiter each day." },
  search: {
    label: "Search appearances",
    detail: "How often their profile appeared in employer searches.",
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
    detail: "Profile completion and tips for filling in missing details.",
  },
};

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

function ConfigEditor({ config }: { readonly config: InsightsConfig }) {
  const [draft, setDraft] = useState(config.metrics);
  const [save, saving] = useSaveInsightConfigMutation();
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const keys = Object.keys(SECTIONS).filter((key) => key in draft);
  const visible = keys.filter((key) => draft[key]).length;

  return (
    <form
      className="min-w-0"
      onChange={() => setNotice(null)}
      onSubmit={async (event) => {
        event.preventDefault();
        setNotice(null);
        try {
          await save({ version: config.version, metrics: draft }).unwrap();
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
      <section className={CARD + " flex flex-col overflow-hidden"}>
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <h2 className="text-base font-medium tracking-tight text-[#18181b]">
            Candidate insights
          </h2>
          <Chip tone="info">
            {visible} of {keys.length} on
          </Chip>
        </div>
        <p className="px-5 pb-4 text-[13px] leading-5 text-[#52525b]">
          All candidates can access Insights. Choose which sections appear in the app and on the
          web.
        </p>
        <div className="divide-y divide-[#ededf0] border-t border-[#ededf0]">
          {keys.map((key) => {
            const Icon = icons[key];
            return (
              <label
                key={key}
                className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-50 sm:px-5"
              >
                <span
                  className={
                    draft[key]
                      ? "rounded-xl bg-blue-50 p-2 text-blue-700"
                      : "rounded-xl bg-slate-100 p-2 text-[#71717a]"
                  }
                >
                  <Icon size={17} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-semibold text-[#18181b]">{SECTIONS[key].label}</span>
                  <span className="block text-[13px] leading-5 text-[#71717a]">
                    {SECTIONS[key].detail}
                  </span>
                </span>
                <Switch
                  label={SECTIONS[key].label}
                  checked={draft[key]}
                  onChange={(checked) => setDraft({ ...draft, [key]: checked })}
                />
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ededf0] bg-[#fafafa] px-5 py-4">
          <p role="status" className="text-[13px] text-[#52525b]">
            {visible
              ? "Employer activity is still recorded for hidden sections."
              : "All sections are off. Saving will hide Insights for everyone."}
          </p>
          <Button type="submit" disabled={saving.isLoading}>
            {saving.isLoading ? "Saving…" : "Save changes"}
          </Button>
        </div>
        {notice && (
          <p
            role="status"
            className={
              notice.ok ? "px-5 pb-4 text-sm text-[#267044]" : "px-5 pb-4 text-sm text-red-700"
            }
          >
            {notice.text}
          </p>
        )}
      </section>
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
        <summary className="text-base font-medium tracking-tight text-[#18181b]">
          Employer activity totals
        </summary>
        <p className="text-sm text-[#52525b]">
          These totals count employer actions across the platform. One candidate can receive several
          views. Pending actions are processed each minute.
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
                header: "Recorded actions",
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
