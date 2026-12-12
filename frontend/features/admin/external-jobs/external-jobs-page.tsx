"use client";

import { useMemo, useState } from "react";
import { ExternalLink, History, Plus, RefreshCw, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { DataTable, type ColumnDef } from "@/components/ui/table";
import { ADMIN_STYLE, AdminTabs, formatAdminDateTime, useAdminHeader, useTabParam } from "@/features/admin/shared/layout";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { baseApi } from "@/store/api/base-api";

import { CareerSiteForm, providerLabels, type PreviewItem, type SourceConfig } from "./career-site-form";
import { ExternalClickAnalytics } from "./external-click-analytics";
import { ImportCareerSites, type CareerSiteImport } from "./import-career-sites";

type Source = SourceConfig & { id: string; enabled: boolean };
type Review = { id: string; title: string; description: string; source_url: string; review_reason: string };
type Run = { started_at: string; found: number; held: number; closed: number; error: string | null };

const prefix = "/admin/external-jobs";
const api = baseApi.injectEndpoints({
  endpoints: (build) => ({
    externalSources: build.query<Source[], void>({ query: () => prefix + "/sources" }),
    importExternalSources: build.mutation<{ created: number; existing: number; enabled: number }, CareerSiteImport>({
      query: (body) => ({ url: prefix + "/sources/import", method: "POST", body }),
    }),
    createExternalSource: build.mutation<Source, SourceConfig>({
      query: (body) => ({ url: prefix + "/sources", method: "POST", body }),
    }),
    previewExternalSource: build.mutation<PreviewItem[], SourceConfig>({
      query: (body) => ({ url: prefix + "/preview", method: "POST", body }),
    }),
    updateExternalSource: build.mutation<Source, { id: string; enabled?: boolean; publish_description?: boolean }>({
      query: ({ id, ...body }) => ({ url: prefix + "/sources/" + id, method: "PATCH", body }),
    }),
    syncExternalSource: build.mutation<void, string>({
      query: (id) => ({ url: prefix + "/sources/" + id + "/sync", method: "POST" }),
    }),
    externalSourceRuns: build.query<Run[], string>({
      query: (id) => prefix + "/sources/" + id + "/runs",
    }),
    externalModeration: build.query<Review[], void>({
      query: () => prefix + "/moderation",
    }),
    updateExternalModeration: build.mutation<void, { id: string; approved: boolean }>({
      query: ({ id, approved }) => ({ url: prefix + "/moderation/" + id, method: "PATCH", body: { approved } }),
    }),
  }),
});

const tabs = ["analytics", "career-sites", "review"] as const;
const count = new Intl.NumberFormat("en-IN");

const runColumns: ColumnDef<Run>[] = [
  { header: "Started", accessorKey: "started_at", cell: (run) => formatAdminDateTime(run.started_at) },
  { header: "Result", id: "result", cell: (run) => (
    <StatusBadge label={run.error ? "Failed" : "Completed"} tone={run.error ? "danger" : "success"} />
  ) },
  { header: "Listings", id: "listings", cell: (run) => run.error
    ? <span className="whitespace-normal text-[#b42318]">{run.error}</span>
    : <span className="whitespace-nowrap">{count.format(run.found)} found · {count.format(run.held)} held · {count.format(run.closed)} closed</span> },
];

export function AdminExternalJobsPage() {
  const [tab, setTab] = useTabParam(tabs, "analytics");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [selectedSource, setSelectedSource] = useState<Source | null>(null);
  const [descriptionSource, setDescriptionSource] = useState<Source | null>(null);
  const [selectedReview, setSelectedReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<unknown>(null);
  const [reviewError, setReviewError] = useState<unknown>(null);
  const headerAction = useMemo(() => (
    <Button type="button" icon={<Plus size={15} aria-hidden="true" />} onClick={() => setAdding(true)}>
      Add career site
    </Button>
  ), []);
  useAdminHeader("external-jobs", "Manage career sites, review imported listings and track outbound clicks", { action: headerAction });

  const sources = api.useExternalSourcesQuery();
  const reviews = api.useExternalModerationQuery(undefined, { pollingInterval: 15000 });
  const history = api.useExternalSourceRunsQuery(selectedSource?.id ?? "", {
    skip: !selectedSource,
    pollingInterval: 10000,
  });
  const [create] = api.useCreateExternalSourceMutation();
  const [importSites] = api.useImportExternalSourcesMutation();
  const [preview] = api.usePreviewExternalSourceMutation();
  const [updateSource] = api.useUpdateExternalSourceMutation();
  const [sync] = api.useSyncExternalSourceMutation();
  const [moderate] = api.useUpdateExternalModerationMutation();

  async function sourceAction(task: () => Promise<unknown>, success: string) {
    setBusy(true);
    setRequestError(null);
    try {
      await task();
      showSuccessFeedback(success);
    } catch (error) {
      setRequestError(error);
    } finally {
      setBusy(false);
    }
  }

  async function reviewListing(job: Review, approved: boolean) {
    setBusy(true);
    setReviewError(null);
    try {
      await moderate({ id: job.id, approved }).unwrap();
      void reviews.refetch();
      setSelectedReview(null);
      showSuccessFeedback(approved ? "Listing approved." : "Listing hidden.");
    } catch (error) {
      setReviewError(error);
    } finally {
      setBusy(false);
    }
  }

  const sourceColumns: ColumnDef<Source>[] = [
    { header: "Company", accessorKey: "company", cell: (source) => (
      <div>
        <p className="font-semibold text-[#172033]">{source.company}</p>
        <a
          href={source.workday_host
            ? "https://" + source.workday_host + "/" + source.board
            : "https://job-boards.greenhouse.io/" + source.board}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex items-center gap-1 text-[12px] text-[#315c9f] hover:underline"
        >
          Career portal <ExternalLink size={11} aria-hidden="true" />
        </a>
      </div>
    ) },
    { header: "Provider", accessorKey: "provider", cell: (source) => providerLabels[source.provider] },
    { header: "Status", id: "status", cell: (source) => (
      <StatusBadge label={source.enabled ? "Enabled" : "Paused"} tone={source.enabled ? "success" : "muted"} />
    ) },
    { header: "Descriptions", id: "descriptions", cell: (source) => (
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDescriptionSource(source)}>
        {source.publish_description ? "Full description" : "Original listing only"}
      </Button>
    ) },
    {
      header: "Actions", id: "actions", headerClassName: "text-right",
      cell: (source) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="ghost" icon={<History size={14} aria-hidden="true" />}
            onClick={() => setSelectedSource(source)}>
            Run history
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void sourceAction(async () => {
            await updateSource({ id: source.id, enabled: !source.enabled }).unwrap();
            void sources.refetch();
          }, source.enabled ? "Career site paused." : "Career site enabled.")}>
            {source.enabled ? "Pause" : "Enable"}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy || !source.enabled} onClick={() => void sourceAction(async () => {
            await sync(source.id).unwrap();
            setSelectedSource(source);
            if (selectedSource?.id === source.id) void history.refetch();
          }, "Sync queued.")}>
            Sync now
          </Button>
        </div>
      ),
    },
  ];
  const reviewColumns: ColumnDef<Review>[] = [
    { header: "Listing", accessorKey: "title", cell: (job) => <span className="font-semibold text-[#172033]">{job.title}</span> },
    { header: "Reason", accessorKey: "review_reason", cell: (job) => (
      <StatusBadge label={job.review_reason} tone="warning" />
    ) },
    { header: "Actions", id: "actions", headerClassName: "text-right", cell: (job) => (
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={() => {
          setReviewError(null);
          setSelectedReview(job);
        }}>Review listing</Button>
      </div>
    ) },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <AdminTabs
        label="External jobs sections"
        tabs={[
          { key: "analytics", label: "Analytics" },
          { key: "career-sites", label: "Career sites", count: sources.data?.length, countTone: "total" },
          { key: "review", label: "Review queue", count: reviews.data?.length },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === "analytics" && <ExternalClickAnalytics />}
      {tab === "career-sites" && (
        <>
          <div className="flex justify-end">
            <Button variant="secondary" icon={<Upload size={15} aria-hidden="true" />} onClick={() => setImporting(true)}>
              Import career sites
            </Button>
          </div>
          {requestError ? <ErrorState error={requestError} fallback="The career-site request failed." /> : null}
          {sources.isError ? <ErrorState error={sources.error} title="Career sites could not be loaded" variant="block"
            onRetry={() => void sources.refetch()} /> : (
            <DataTable columns={sourceColumns} data={sources.data ?? []} keyExtractor={(source) => source.id}
              isLoading={sources.isLoading} itemLabel="career sites" emptyTitle="No career sites configured"
              emptySubtitle="Add a public Workday or Greenhouse board to import listings." />
          )}
        </>
      )}
      {tab === "review" && (
        reviews.isError ? <ErrorState error={reviews.error} title="Review queue could not be loaded" variant="block"
          onRetry={() => void reviews.refetch()} /> : (
          <DataTable columns={reviewColumns} data={reviews.data ?? []} keyExtractor={(job) => job.id}
            isLoading={reviews.isLoading} itemLabel="listings" emptyTitle="No listings awaiting review"
            emptySubtitle="Flagged listings will appear here for a decision." />
        )
      )}

      {importing && <ImportCareerSites
        onClose={() => setImporting(false)}
        onImport={async (request) => {
          const result = await importSites(request).unwrap();
          void sources.refetch();
          showSuccessFeedback(`${result.created} added, ${result.existing} already present, ${result.enabled} enabled.`);
        }}
      />}
      {adding && <CareerSiteForm
        onClose={() => setAdding(false)}
        onPreview={(config) => preview(config).unwrap()}
        onSave={async (config) => {
          await create(config).unwrap();
          void sources.refetch();
          setTab("career-sites");
          showSuccessFeedback("Career site saved in paused status.");
        }}
      />}
      {descriptionSource && <ConfirmModal
        open
        title={descriptionSource.publish_description ? "Hide full descriptions?" : "Publish full descriptions?"}
        description={descriptionSource.publish_description
          ? `Visitors can still find the full description for ${descriptionSource.company} jobs on the career site.`
          : `Publish the full descriptions for ${descriptionSource.company} jobs if the company allows republication.`}
        confirmLabel={descriptionSource.publish_description ? "Hide descriptions" : "Publish descriptions"}
        confirmLoading={busy}
        onClose={() => setDescriptionSource(null)}
        onConfirm={() => void sourceAction(async () => {
          const publish = !descriptionSource.publish_description;
          await updateSource({ id: descriptionSource.id, publish_description: publish }).unwrap();
          setDescriptionSource(null);
          void sources.refetch();
        }, "Description setting saved.")}
      />}
      {selectedSource && (
        <Modal open title="Run history" description={selectedSource.company}
          onClose={() => setSelectedSource(null)} panelClassName="max-w-[720px]">
          {history.isError ? <ErrorState error={history.error} fallback="Run history could not be loaded."
            onRetry={() => void history.refetch()} /> : (
            <DataTable columns={runColumns} data={history.currentData ?? []} keyExtractor={(run) => run.started_at}
              isLoading={history.isFetching && !history.currentData} hidePagination emptyTitle="No completed runs yet" />
          )}
          <div className="mt-4 flex justify-end">
            <Button size="sm" variant="secondary" icon={<RefreshCw size={14} aria-hidden="true" />}
              disabled={history.isFetching} onClick={() => void history.refetch()}>Refresh</Button>
          </div>
        </Modal>
      )}
      {selectedReview && (
        <Modal open title={selectedReview.title} description={selectedReview.review_reason}
          onClose={() => setSelectedReview(null)} closeDisabled={busy}>
          {reviewError ? <ErrorState error={reviewError} fallback="The listing could not be updated." /> : null}
          {selectedReview.description && (
            <p className={ADMIN_STYLE.muted + " mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap break-words"}>
              {selectedReview.description}
            </p>
          )}
          <a className="mt-3 inline-flex text-[13px] font-medium text-[#315c9f] underline"
            href={selectedReview.source_url} target="_blank" rel="noopener noreferrer">Original listing</a>
          <div className="mt-4 flex justify-end gap-2 border-t border-[#e5e8ee] pt-4">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void reviewListing(selectedReview, false)}>Hide</Button>
            <Button size="sm" disabled={busy} onClick={() => void reviewListing(selectedReview, true)}>Approve</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
