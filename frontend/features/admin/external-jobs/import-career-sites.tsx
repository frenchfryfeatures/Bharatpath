"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { FormField, a11y, inputClass } from "@/features/admin/shared/form";

export type CareerSiteImport = {
  sites: { company: string; url: string }[];
  enable_api_boards: boolean;
};

// One request carries at most this many rows; import a longer list in several goes.
const MAX_ROWS = 5000;
const MAX_BYTES = 800_000;

export function ImportCareerSites({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: (request: CareerSiteImport) => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [rows, setRows] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState<unknown>(null);
  const id = "career-site-import-rows";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const lines = String(form.get("sites") ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const sites = lines.map((line) => {
      const [company, url] = line.split("|").map((value) => value.trim());
      return { company, url };
    });
    const invalid = sites.findIndex(({ company, url }) => !company || !url);
    if (lines.length < 1 || lines.length > MAX_ROWS) {
      setFieldError(`Enter between 1 and ${MAX_ROWS.toLocaleString("en-IN")} career sites.`);
      return;
    }
    if (invalid !== -1) {
      setFieldError(`Row ${invalid + 1} needs a company name and URL separated by |.`);
      return;
    }
    setFieldError(undefined);
    setError(null);
    setPending(true);
    try {
      await onImport({ sites, enable_api_boards: form.has("enable_api_boards") });
      onClose();
    } catch (requestError) {
      setError(requestError);
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal open title="Import career sites" description="Paste public Lever, Ashby, SmartRecruiters, Recruitee, Greenhouse or Workday career sites."
      onClose={onClose} closeDisabled={pending}>
      <form className="space-y-4" onSubmit={submit}>
        <FormField id={id} label="Career sites" error={fieldError}
          hint="Use one company name | board URL per line. Existing boards are skipped, and so is any company already on BharatPath.">
          <textarea {...a11y(id, fieldError)} name="sites" rows={8} maxLength={MAX_BYTES}
            value={rows} onChange={(event) => setRows(event.target.value)}
            placeholder="Company name | https://job-boards.greenhouse.io/company"
            className={inputClass(Boolean(fieldError), "resize-y py-2.5")} />
        </FormField>
        <label className="grid gap-1 text-[12px] font-semibold text-[#344054]">
          Or load a text list
          <input type="file" accept=".txt,text/plain"
            className="max-w-full text-[13px] font-normal file:mr-2 file:cursor-pointer file:rounded-md file:border file:border-[#dfe2e8] file:bg-[#fafbfc] file:px-2 file:py-1 file:text-[#344054]"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              if (file.size > MAX_BYTES) {
                setFieldError("Choose a text file smaller than 800 KB.");
                return;
              }
              try {
                setRows(await file.text());
                setFieldError(undefined);
              } catch {
                setFieldError("The text file could not be read.");
              }
            }} />
        </label>
        <label className="flex items-start gap-2.5 rounded-lg border border-[#e5e8ee] bg-[#fafbfc] px-3 py-2.5 text-[13px] text-[#344054]">
          <input type="checkbox" name="enable_api_boards" className="mt-0.5 size-4 shrink-0 accent-[#315c9f]" />
          Enable new Lever, Ashby, SmartRecruiters, Recruitee and Greenhouse boards for scheduled imports. New Workday boards start paused.
        </label>
        {error ? <ErrorState error={error} fallback="The career sites could not be imported." /> : null}
        <div className="flex justify-end gap-2 border-t border-[#e5e8ee] pt-4">
          <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={pending}>Import boards</Button>
        </div>
      </form>
    </Modal>
  );
}
