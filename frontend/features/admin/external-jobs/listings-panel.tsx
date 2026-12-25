"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { SearchInput } from "@/components/ui/search-input";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import { StatusBadge } from "@/components/ui/status-badge";
import { DataTable, type ColumnDef } from "@/components/ui/table";
import { formatAdminDateTime } from "@/features/admin/shared/layout";
import { givesWay } from "@/lib/api/error-message";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";

import { ListingForm } from "./listing-form";
import {
  listingsApi,
  statusLabels,
  statusTones,
  type Listing,
  type ListingStatus,
} from "./listings-api";

const count = new Intl.NumberFormat("en-IN");
const statusFilters: ("all" | ListingStatus)[] = [
  "all", "live", "held", "hidden", "closed", "expired", "aged", "duplicate", "deleted", "paused", "blocked",
];

type Props = { sourceId: string; company: string; onClose: () => void; onChanged: () => void };

/**
 * Every listing one career site holds, whatever became of it, with staff's four moves:
 * add, edit, delete and restore. A delete is a soft one that the nightly read respects.
 */
export function ListingsPanel({ sourceId, company, onClose, onChanged }: Props) {
  const [status, setStatus] = useState<"all" | ListingStatus>("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  // Cursors of the pages already visited, so Previous can go back without a second API.
  const [cursors, setCursors] = useState<string[]>([]);
  const [form, setForm] = useState<{ id?: string } | null>(null);
  const [deleting, setDeleting] = useState<Listing | null>(null);
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<unknown>(null);

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setCursors([]);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const cursor = cursors.at(-1);
  const page = listingsApi.useSourceListingsQuery({ sourceId, status, q: query, cursor });
  const [remove] = listingsApi.useDeleteListingMutation();
  const [restore] = listingsApi.useRestoreListingMutation();

  async function act(task: () => Promise<unknown>, success: string) {
    setBusy(true);
    setRequestError(null);
    try {
      await task();
      showSuccessFeedback(success);
      void page.refetch();
      onChanged();
    } catch (error) {
      setRequestError(error);
    } finally {
      setBusy(false);
    }
  }

  const counts = page.data?.counts ?? {};
  const options = statusFilters.map((value) => {
    const label = value === "all" ? "All listings" : statusLabels[value];
    const n = value === "all"
      ? Object.values(counts).reduce((sum, each) => sum + (each ?? 0), 0)
      : counts[value] ?? 0;
    return { value, label: page.data ? `${label} (${count.format(n)})` : label };
  });

  const columns: ColumnDef<Listing>[] = [
    { header: "Listing", id: "title", cell: (job) => (
      <div className="min-w-[220px]">
        <p className="font-semibold text-[#172033]">{job.title}</p>
        <p className="mt-0.5 text-[12px] text-[#687182]">{job.locations.join(" · ") || "No place"}</p>
        {job.status_note && <p className="mt-0.5 text-[12px] text-[#8c681d]">{job.status_note}</p>}
      </div>
    ) },
    { header: "Status", id: "status", cell: (job) => (
      <div className="flex flex-col items-start gap-1">
        <StatusBadge label={statusLabels[job.status]} tone={statusTones[job.status]} />
        <span className="text-[11px] text-[#7b8494]">
          {job.origin === "manual" ? "Added by staff" : job.admin_edited ? "Edited by staff" : "From the career site"}
        </span>
      </div>
    ) },
    { header: "First seen", id: "seen", cell: (job) => (
      <span className="whitespace-nowrap text-[12px]">{formatAdminDateTime(job.first_seen_at)}</span>
    ) },
    { header: "Actions", id: "actions", headerClassName: "text-right", cell: (job) => (
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button size="sm" variant="ghost" aria-label={`Open ${job.title} on the company site`}
          icon={<ExternalLink size={14} aria-hidden="true" />}
          onClick={() => window.open(job.apply_url, "_blank", "noopener,noreferrer")}>
          Open
        </Button>
        {job.status === "deleted" ? (
          <Button size="sm" variant="secondary" disabled={busy} icon={<RotateCcw size={14} aria-hidden="true" />}
            onClick={() => void act(() => restore({ sourceId, id: job.id }).unwrap(), "Listing restored.")}>
            Restore
          </Button>
        ) : (
          <>
            <Button size="sm" variant="secondary" disabled={busy} icon={<Pencil size={14} aria-hidden="true" />}
              onClick={() => setForm({ id: job.id })}>Edit</Button>
            <Button size="sm" variant="secondary" disabled={busy} icon={<Trash2 size={14} aria-hidden="true" />}
              onClick={() => setDeleting(job)}>Delete</Button>
          </>
        )}
      </div>
    ) },
  ];

  return (
    <>
      <Modal open title="Listings" description={company} onClose={onClose} panelClassName="max-w-[980px]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[200px] flex-1">
            <SearchInput value={search} onChange={(event) => setSearch(event.target.value)}
              onClear={() => setSearch("")} placeholder="Search title or city" aria-label="Search listings" />
          </div>
          <SelectDropdown ariaLabel="Listing status" value={status} options={options} containerClassName="w-[240px]"
            onChange={(value) => {
              setStatus(value as "all" | ListingStatus);
              setCursors([]);
            }} />
          <Button icon={<Plus size={15} aria-hidden="true" />} onClick={() => setForm({})}>Add listing</Button>
        </div>
        {requestError ? <div className="mt-3"><ErrorState error={requestError} fallback="The listing request failed." /></div> : null}
        <div className="mt-3">
          {givesWay(page) ? <ErrorState error={page.error} title="Listings could not be loaded" variant="block"
            onRetry={() => void page.refetch()} /> : (
            <DataTable
              columns={columns}
              data={page.currentData?.items ?? []}
              keyExtractor={(job) => job.id}
              isLoading={page.isFetching && !page.currentData}
              itemLabel="listings"
              pageSize={20}
              paginationMode="cursor"
              currentPage={cursors.length + 1}
              hasNextPage={Boolean(page.currentData?.next_cursor)}
              onNextPage={() => {
                const next = page.currentData?.next_cursor;
                if (next) setCursors((all) => [...all, next]);
              }}
              onPreviousPage={() => setCursors((all) => all.slice(0, -1))}
              searching={Boolean(query)}
              emptyTitle="No listings here"
              emptySubtitle={query || status !== "all"
                ? "Nothing matches this search or status."
                : "The nightly read has not found any yet. Add one, or use Sync now."}
            />
          )}
        </div>
      </Modal>

      {form && (
        <ListingForm sourceId={sourceId} listingId={form.id} onClose={() => setForm(null)}
          onSaved={(message) => {
            showSuccessFeedback(message);
            void page.refetch();
            onChanged();
          }} />
      )}
      {deleting && (
        <ConfirmModal
          open
          title="Delete this listing?"
          description={`"${deleting.title}" stops showing on the board. The nightly read will not bring it back; you can restore it here at any time.`}
          confirmLabel="Delete listing"
          tone="danger"
          confirmLoading={busy}
          onClose={() => setDeleting(null)}
          onConfirm={() => void act(async () => {
            await remove({ sourceId, id: deleting.id }).unwrap();
            setDeleting(null);
          }, "Listing deleted.")}
        />
      )}
    </>
  );
}
