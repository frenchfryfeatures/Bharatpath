"use client";

import { type FormEvent, useMemo, useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { DataTable, type ColumnDef } from "@/components/ui/table";
import { ADMIN_STYLE, useAdminHeader } from "@/features/admin/shared/layout";
import { givesWay } from "@/lib/api/error-message";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { baseApi } from "@/store/api/base-api";

import registry from "@/content/gov-sources.json";

type Fields = { name: string; homepage: string; state: string; category: string | null };
type Source = Fields & { id: string; enabled: boolean; imports_notices: boolean };

const path = "/admin/government-job-sources";
const locations = [...new Set(registry.sources.map((source) => source.state))].sort();
const api = baseApi.enhanceEndpoints({ addTagTypes: ["GovernmentJobSources"] }).injectEndpoints({
  endpoints: (build) => ({
    governmentJobSources: build.query<Source[], void>({
      query: () => path,
      providesTags: ["GovernmentJobSources"],
    }),
    saveGovernmentJobSource: build.mutation<Source, { id?: string; details: Fields }>({
      query: ({ id, details }) => ({
        url: id ? `${path}/${id}` : path,
        method: id ? "PUT" : "POST",
        body: details,
      }),
      invalidatesTags: ["GovernmentJobSources"],
    }),
    changeGovernmentJobSourceStatus: build.mutation<void, Source>({
      query: (source) => source.enabled
        ? { url: `${path}/${source.id}`, method: "DELETE" }
        : { url: `${path}/${source.id}/restore`, method: "POST" },
      invalidatesTags: ["GovernmentJobSources"],
    }),
  }),
});

export function AdminGovernmentSourcesPage() {
  const [editing, setEditing] = useState<Source | "new" | null>(null);
  const [changing, setChanging] = useState<Source | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<unknown>(null);
  const sources = api.useGovernmentJobSourcesQuery();
  const [save, { isLoading: saving }] = api.useSaveGovernmentJobSourceMutation();
  const [changeStatus, { isLoading: changingStatus }] = api.useChangeGovernmentJobSourceStatusMutation();

  const action = useMemo(() => <Button type="button" icon={<Plus size={15} />} onClick={() => {
    setError(null);
    setEditing("new");
  }}>Add website</Button>, []);
  useAdminHeader("government-job-sources", "Manage the official websites shown in the Government Jobs Bulletin", { action });

  const current = editing && editing !== "new" ? editing : null;
  const rows = (sources.data ?? []).filter((source) =>
    `${source.name} ${source.state} ${source.homepage}`.toLowerCase().includes(search.trim().toLowerCase()));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    setError(null);
    try {
      await save({
        id: current?.id,
        details: { name: field("name"), homepage: field("homepage"), state: field("state"), category: field("category") || null },
      }).unwrap();
      setEditing(null);
      showSuccessFeedback(current ? "Website updated." : "Website added.");
    } catch (failure) {
      setError(failure);
    }
  }

  async function confirmStatus(source: Source) {
    setError(null);
    try {
      await changeStatus(source).unwrap();
      setChanging(null);
      showSuccessFeedback(source.enabled ? "Website archived." : "Website restored.");
    } catch (failure) {
      setError(failure);
    }
  }

  const columns: ColumnDef<Source>[] = [
    { header: "Website", id: "website", cell: (source) => (
      <div className="min-w-48 whitespace-normal">
        <div className="font-semibold">{source.name}</div>
        <a className="break-all text-xs text-[#5b4fcf] hover:underline" href={source.homepage}
          target="_blank" rel="noopener noreferrer">{source.homepage}</a>
      </div>
    ) },
    { header: "Location", accessorKey: "state", cellClassName: "whitespace-normal" },
    { header: "Category", accessorKey: "category", cell: (source) => source.category ?? "—" },
    { header: "Source type", id: "type", cell: (source) => source.imports_notices ? "Configured feed" : "Directory link" },
    { header: "Status", id: "status", cell: (source) =>
      <StatusBadge label={source.enabled ? "Published" : "Archived"} tone={source.enabled ? "success" : "neutral"} /> },
    { header: "Actions", id: "actions", cell: (source) => (
      <div className="flex gap-1">
        <Button size="sm" variant="outline" onClick={() => { setError(null); setEditing(source); }}>Edit</Button>
        <Button size="sm" variant="ghost" onClick={() => { setError(null); setChanging(source); }}>
          {source.enabled ? "Archive" : "Restore"}
        </Button>
      </div>
    ) },
  ];

  return (
    <div className="space-y-4">
      {givesWay(sources) ? <ErrorState error={sources.error} variant="block" onRetry={sources.refetch} /> : (
        <DataTable columns={columns} data={rows} keyExtractor={(row) => row.id} searching={Boolean(search.trim())}
          isLoading={sources.isLoading} itemLabel="websites" emptyTitle="No recruitment websites"
          header={<div className="border-b border-[#e5e8ee] p-4">
            <input type="search" aria-label="Search government job sources" placeholder="Search website or location"
              className={`${ADMIN_STYLE.input} max-w-sm`} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>} />
      )}
      <Modal open={editing !== null} title={current ? "Edit website" : "Add website"}
        description={current?.imports_notices ? "These fields update the directory entry. The notice feed is configured separately." : "Publish an official recruitment website in the directory."}
        onClose={() => setEditing(null)} closeDisabled={saving}>
        <form key={current?.id ?? "new"} className="mt-4 grid gap-4" onSubmit={submit}>
          <label className={ADMIN_STYLE.label}>Website name
            <input required name="name" maxLength={200} defaultValue={current?.name} className={`${ADMIN_STYLE.input} mt-1`} />
          </label>
          <label className={ADMIN_STYLE.label}>Official website URL
            <input required type="url" name="homepage" maxLength={2048} placeholder="https://"
              defaultValue={current?.homepage} className={`${ADMIN_STYLE.input} mt-1`} />
          </label>
          <label className={ADMIN_STYLE.label}>State or union territory
            <select name="state" defaultValue={current?.state ?? "All India"} className={`${ADMIN_STYLE.input} mt-1`}>
              {[...new Set([...locations, ...(current ? [current.state] : [])])].map((location) =>
                <option key={location}>{location}</option>)}
            </select>
          </label>
          <label className={ADMIN_STYLE.label}>Category (optional)
            <input name="category" maxLength={100} defaultValue={current?.category ?? ""} className={`${ADMIN_STYLE.input} mt-1`} />
          </label>
          {Boolean(error) && <ErrorState error={error} />}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" isLoading={saving}>{current ? "Save changes" : "Publish website"}</Button>
          </div>
        </form>
      </Modal>
      {changing && <ConfirmModal open title={changing.enabled ? "Archive website?" : "Restore website?"}
        description={changing.enabled
          ? `${changing.name} and its imported notices will be hidden from the bulletin.`
          : `${changing.name} will return to the public bulletin.`}
        confirmLabel={changing.enabled ? "Archive" : "Restore"} confirmLoading={changingStatus}
        onClose={() => setChanging(null)} onConfirm={() => void confirmStatus(changing)}>
        {Boolean(error) && <ErrorState error={error} />}
      </ConfirmModal>}
    </div>
  );
}
