"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import { StatusBadge } from "@/components/ui/status-badge";
import { givesWay } from "@/lib/api/error-message";
import { FormField, INPUT_HEIGHT, a11y, hasErrors, inputClass, type FieldErrors } from "@/features/admin/shared/form";

import { listingsApi, type ListingDetail, type ListingWrite } from "./listings-api";

type Field = "title" | "locations" | "apply_url" | "source_url" | "experience";

const workModes = [
  { value: "", label: "Not stated" },
  { value: "ONSITE", label: "On-site" },
  { value: "HYBRID", label: "Hybrid" },
  { value: "REMOTE", label: "Remote" },
];

const isoDay = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "";

const optionalNumber = (value: string) => (value.trim() === "" ? null : Number(value));

type Props = {
  sourceId: string;
  /** The listing to change; absent to add one. */
  listingId?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
};

/** Loads the listing being edited, then hands it to the form below, which owns the typing. */
export function ListingForm({ sourceId, listingId, onClose, onSaved }: Props) {
  const detail = listingsApi.useSourceListingQuery(
    { sourceId, id: listingId ?? "" },
    { skip: !listingId, refetchOnMountOrArgChange: true },
  );
  const editing = Boolean(listingId);
  const waiting = editing && !detail.data && !detail.isError;
  return (
    <Modal open title={editing ? "Edit listing" : "Add a listing"} panelClassName="max-w-[760px]"
      description={editing
        ? "Saving takes this listing out of the nightly read: the source can still close it, but it can no longer overwrite your words."
        : "A listing you write stays until you delete it. It must be a job in India with the company's own link."}
      onClose={onClose}>
      {givesWay(detail) ? (
        <ErrorState error={detail.error} fallback="The listing could not be loaded." onRetry={() => void detail.refetch()} />
      ) : waiting ? (
        <p className="py-6 text-[13px] text-[#687182]">Loading listing…</p>
      ) : (
        <ListingFormBody sourceId={sourceId} listingId={listingId} current={detail.data} onClose={onClose} onSaved={onSaved} />
      )}
    </Modal>
  );
}

type BodyProps = Props & { current?: ListingDetail };

function ListingFormBody({ sourceId, listingId, current, onClose, onSaved }: BodyProps) {
  const [create] = listingsApi.useCreateListingMutation();
  const [update] = listingsApi.useUpdateListingMutation();
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const [requestError, setRequestError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const [workMode, setWorkMode] = useState<string>(current?.work_mode ?? "");
  const editing = Boolean(listingId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const body: ListingWrite = {
      title: text("title"),
      locations: text("locations").split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
      apply_url: text("apply_url"),
      source_url: text("source_url") || null,
      description: String(data.get("description") ?? ""),
      work_mode: (workMode || null) as ListingWrite["work_mode"],
      employment_type: text("employment_type") || null,
      department: text("department") || null,
      experience_min_years: optionalNumber(text("experience_min_years")),
      experience_max_years: optionalNumber(text("experience_max_years")),
      valid_through: text("valid_through") ? `${text("valid_through")}T23:59:59+05:30` : null,
      skills: text("skills").split(",").map((skill) => skill.trim()).filter(Boolean),
    };
    const invalid: FieldErrors<Field> = {};
    if (body.title.length < 2) invalid.title = "Enter the job title.";
    if (!body.locations.length) invalid.locations = "Enter at least one place in India, one per line.";
    if (!/^https:\/\/\S+$/.test(body.apply_url)) invalid.apply_url = "Enter the company's own https link.";
    if (body.source_url && !/^https:\/\/\S+$/.test(body.source_url)) invalid.source_url = "Enter an https link, or leave it empty.";
    const { experience_min_years: low, experience_max_years: high } = body;
    if ([low, high].some((value) => value !== null && (!Number.isInteger(value) || value < 0 || value > 60))
      || (low !== null && high !== null && high < low)) {
      invalid.experience = "Enter whole years from 0 to 60, with the maximum at least the minimum.";
    }
    setErrors(invalid);
    setRequestError(null);
    if (hasErrors(invalid)) return;

    setPending(true);
    try {
      if (listingId) {
        await update({ sourceId, id: listingId, body }).unwrap();
        onSaved("Listing saved.");
      } else {
        await create({ sourceId, body }).unwrap();
        onSaved("Listing added.");
      }
      onClose();
    } catch (error) {
      setRequestError(error);
    } finally {
      setPending(false);
    }
  }

  function input(name: Field, label: string, value: string, options: { maxLength: number; placeholder?: string; hint?: string }) {
    const id = "listing-" + name;
    return (
      <FormField id={id} label={label} error={errors[name]} hint={options.hint}>
        <input {...a11y(id, errors[name])} name={name} defaultValue={value} maxLength={options.maxLength}
          placeholder={options.placeholder} className={inputClass(Boolean(errors[name]), INPUT_HEIGHT)} />
      </FormField>
    );
  }

  const plainInput = (
    id: string,
    name: string,
    label: string,
    value: string | number | null | undefined,
    extra: { maxLength?: number; placeholder?: string; inputMode?: "numeric"; error?: string } = {},
  ) => (
    <FormField id={id} label={label} error={extra.error}>
      <input {...a11y(id, extra.error)} name={name} defaultValue={value ?? ""} maxLength={extra.maxLength}
        placeholder={extra.placeholder} inputMode={extra.inputMode}
        className={inputClass(Boolean(extra.error), INPUT_HEIGHT)} />
    </FormField>
  );

  return (
    <form noValidate className="space-y-4" onSubmit={submit}>
      {editing && current && (
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#687182]">
          <StatusBadge label={current.origin === "manual" ? "Added by staff" : "Read from the career site"} tone="neutral" />
          {current.admin_edited && current.origin === "import" && <StatusBadge label="Edited by staff" tone="info" />}
          {current.review_reason && <StatusBadge label={current.review_reason} tone="warning" />}
        </div>
      )}
      {input("title", "Job title", current?.title ?? "", { maxLength: 300 })}
      <FormField id="listing-locations" label="Places in India" error={errors.locations}
        hint="One per line. Any city in India; add the state if the city is not well known, for example Lucknow, Uttar Pradesh.">
        <textarea {...a11y("listing-locations", errors.locations)} name="locations" rows={3}
          defaultValue={(current?.locations ?? []).join("\n")}
          className={inputClass(Boolean(errors.locations), "resize-y py-2.5")} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        {input("apply_url", "Apply link", current?.apply_url ?? "", { maxLength: 2000, placeholder: "https://company.com/careers/role" })}
        {input("source_url", "Listing page (optional)",
          current?.source_url && current.source_url !== current.apply_url ? current.source_url : "",
          { maxLength: 2000, hint: "Leave empty to use the apply link." })}
      </div>
      <FormField id="listing-description" label="Description">
        <textarea id="listing-description" name="description" rows={6} maxLength={30000}
          defaultValue={current?.description ?? ""} className={inputClass(false, "resize-y py-2.5")} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField id="listing-work-mode" label="Work mode">
          <SelectDropdown id="listing-work-mode" ariaLabel="Work mode" value={workMode} options={workModes} onChange={setWorkMode} />
        </FormField>
        {plainInput("listing-employment", "employment_type", "Employment type", current?.employment_type, { maxLength: 80, placeholder: "Full time" })}
        {plainInput("listing-department", "department", "Department", current?.department, { maxLength: 120 })}
        {plainInput("listing-experience-min", "experience_min_years", "Experience from (years)", current?.experience_min_years, { inputMode: "numeric", error: errors.experience })}
        {plainInput("listing-experience-max", "experience_max_years", "Experience to (years)", current?.experience_max_years, { inputMode: "numeric" })}
        <FormField id="listing-valid-through" label="Closes on (optional)">
          <input id="listing-valid-through" name="valid_through" type="date" defaultValue={isoDay(current?.valid_through)}
            className={inputClass(false, INPUT_HEIGHT)} />
        </FormField>
      </div>
      <FormField id="listing-skills" label="Skills" hint="Separated by commas.">
        <input id="listing-skills" name="skills" defaultValue={(current?.skills ?? []).join(", ")}
          className={inputClass(false, INPUT_HEIGHT)} />
      </FormField>
      {requestError ? <ErrorState error={requestError} fallback="The listing could not be saved." /> : null}
      <div className="flex justify-end gap-2 border-t border-[#e5e8ee] pt-4">
        <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>Cancel</Button>
        <Button type="submit" isLoading={pending}>{editing ? "Save changes" : "Add listing"}</Button>
      </div>
    </form>
  );
}
