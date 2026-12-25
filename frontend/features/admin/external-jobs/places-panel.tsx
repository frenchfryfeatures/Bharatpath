"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { SearchInput } from "@/components/ui/search-input";
import { StatusBadge } from "@/components/ui/status-badge";
import { DataTable, type ColumnDef } from "@/components/ui/table";
import { INPUT_HEIGHT, inputClass } from "@/features/admin/shared/form";
import { givesWay } from "@/lib/api/error-message";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";

import { listingsApi, type Place } from "./listings-api";

const count = new Intl.NumberFormat("en-IN");

/**
 * The cities the import recognises in a posting that does not say "India".
 *
 * There is no fixed list to maintain: a city is learned the first time a posting names it
 * together with India. This is only where staff add one the imports have not met, or take
 * away one that was learned by mistake.
 */
export function PlacesPanel({ onClose }: { onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<unknown>(null);
  const [fieldError, setFieldError] = useState<string>();

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setCursors([]);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const places = listingsApi.useExternalPlacesQuery({ q: query, cursor: cursors.at(-1) });
  const [add] = listingsApi.useAddExternalPlaceMutation();
  const [remove] = listingsApi.useRemoveExternalPlaceMutation();

  async function addPlace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("place") ?? "").trim();
    if (name.length < 2) {
      setFieldError("Enter the name of an Indian city.");
      return;
    }
    setFieldError(undefined);
    setBusy(true);
    setRequestError(null);
    try {
      await add(name).unwrap();
      form.reset();
      showSuccessFeedback(`${name} added.`);
      void places.refetch();
    } catch (error) {
      setRequestError(error);
    } finally {
      setBusy(false);
    }
  }

  async function removePlace(place: Place) {
    setBusy(true);
    setRequestError(null);
    try {
      await remove(place.name_key).unwrap();
      showSuccessFeedback(`${place.name} removed.`);
      void places.refetch();
    } catch (error) {
      setRequestError(error);
    } finally {
      setBusy(false);
    }
  }

  const columns: ColumnDef<Place>[] = [
    { header: "City", id: "name", cell: (place) => <span className="font-semibold text-[#172033]">{place.name}</span> },
    { header: "Added by", id: "origin", cell: (place) => (
      <StatusBadge label={place.origin === "staff" ? "Staff" : "Learned from postings"} tone={place.origin === "staff" ? "info" : "neutral"} />
    ) },
    { header: "Postings", id: "seen", cell: (place) => count.format(place.jobs_seen) },
    { header: "", id: "actions", headerClassName: "text-right", cell: (place) => (
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" disabled={busy} icon={<X size={14} aria-hidden="true" />}
          aria-label={`Remove ${place.name}`} onClick={() => void removePlace(place)}>Remove</Button>
      </div>
    ) },
  ];

  return (
    <Modal open title="Cities the imports recognise" panelClassName="max-w-[760px]" onClose={onClose}
      description="Any city in India is read. A posting is kept when it says India, names an Indian state, or names a city listed here.">
      <form className="flex flex-wrap items-start gap-2" onSubmit={addPlace} noValidate>
        <div className="min-w-[200px] flex-1">
          <input name="place" maxLength={60} placeholder="Add a city, for example Ujjain" aria-label="City to add"
            aria-invalid={Boolean(fieldError)} className={inputClass(Boolean(fieldError), INPUT_HEIGHT)} />
          {fieldError && <p role="alert" className="mt-1 text-[12px] text-[#b42318]">{fieldError}</p>}
        </div>
        <Button type="submit" disabled={busy} icon={<Plus size={15} aria-hidden="true" />}>Add city</Button>
      </form>
      {requestError ? <div className="mt-3"><ErrorState error={requestError} fallback="The city could not be changed." /></div> : null}
      <div className="mt-4">
        <SearchInput value={search} onChange={(event) => setSearch(event.target.value)} onClear={() => setSearch("")}
          placeholder="Search cities" aria-label="Search cities" />
      </div>
      <div className="mt-3">
        {givesWay(places) ? <ErrorState error={places.error} title="Cities could not be loaded" variant="block"
          onRetry={() => void places.refetch()} /> : (
          <DataTable
            columns={columns}
            data={places.currentData?.items ?? []}
            keyExtractor={(place) => place.name_key}
            isLoading={places.isFetching && !places.currentData}
            itemLabel="cities"
            pageSize={50}
            paginationMode="cursor"
            currentPage={cursors.length + 1}
            hasNextPage={Boolean(places.currentData?.next_cursor)}
            onNextPage={() => {
              const next = places.currentData?.next_cursor;
              if (next) setCursors((all) => [...all, next]);
            }}
            onPreviousPage={() => setCursors((all) => all.slice(0, -1))}
            searching={Boolean(query)}
            emptyTitle="No cities yet"
            emptySubtitle="They appear as the nightly read meets postings that name a city with India."
          />
        )}
      </div>
    </Modal>
  );
}
