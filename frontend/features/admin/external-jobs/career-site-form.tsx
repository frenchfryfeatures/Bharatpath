"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import { StatusBadge } from "@/components/ui/status-badge";
import { FormField, INPUT_HEIGHT, a11y, hasErrors, inputClass, type FieldErrors } from "@/features/admin/shared/form";

export type Provider = "greenhouse" | "workday" | "lever" | "ashby" | "smartrecruiters" | "recruitee";

export type SourceConfig = {
  company: string;
  provider: Provider;
  board: string;
  workday_host: string | null;
  india_facet: string | null;
  publish_description: boolean;
  website: string | null;
};

export type PreviewItem = {
  external_id: string;
  title: string;
  locations: string[];
  review_reason: string | null;
};

export const providerLabels: Record<Provider, string> = {
  lever: "Lever",
  ashby: "Ashby",
  smartrecruiters: "SmartRecruiters",
  recruitee: "Recruitee",
  greenhouse: "Greenhouse",
  workday: "Workday",
};
const providers = Object.entries(providerLabels).map(([value, label]) => ({ value, label }));
const isProvider = (value: string): value is Provider => value in providerLabels;

/** What the provider's public career-board URL calls the part that names the company. */
const boardHints: Record<Provider, { label: string; placeholder: string; error: string }> = {
  lever: { label: "Board name", placeholder: "company-name", error: "Enter the name from jobs.lever.co/<name>." },
  ashby: { label: "Board name", placeholder: "company-name", error: "Enter the name from jobs.ashbyhq.com/<name>." },
  smartrecruiters: { label: "Company identifier", placeholder: "CompanyName", error: "Enter the identifier from jobs.smartrecruiters.com/<identifier>." },
  recruitee: { label: "Subdomain", placeholder: "company-name", error: "Enter the subdomain from <name>.recruitee.com." },
  greenhouse: { label: "Board token", placeholder: "company-name", error: "Enter the token from the Greenhouse board URL." },
  workday: { label: "Career site name", placeholder: "Careers", error: "Enter the site name from the Workday URL." },
};

/** The boards read through the provider's own public JSON need nothing but a name. */
export const publicApiProviders: Provider[] = ["greenhouse", "lever", "ashby", "smartrecruiters", "recruitee"];
type Field = "company" | "board" | "host" | "facet" | "website";

type Props = {
  onClose: () => void;
  onPreview: (config: SourceConfig) => Promise<PreviewItem[]>;
  onSave: (config: SourceConfig) => Promise<void>;
};

export function CareerSiteForm({ onClose, onPreview, onSave }: Props) {
  const [provider, setProvider] = useState<Provider>("lever");
  const [sample, setSample] = useState<PreviewItem[] | null>(null);
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const [requestError, setRequestError] = useState<unknown>(null);
  const [pending, setPending] = useState<"preview" | "save" | null>(null);
  const isWorkday = provider === "workday";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const read = (name: Field) => String(data.get(name) ?? "").trim();
    const config: SourceConfig = {
      provider,
      company: read("company"),
      board: read("board"),
      workday_host: isWorkday ? read("host").toLowerCase() : null,
      india_facet: isWorkday ? read("facet") || null : null,
      publish_description: data.has("publish_description"),
      website: read("website") || null,
    };
    const invalid: FieldErrors<Field> = {};
    if (!config.company) invalid.company = "Enter a company name.";
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(config.board)) {
      invalid.board = boardHints[provider].error;
    }
    if (config.website && !/^(https?:\/\/)?[^\s/]+\.[^\s/]+(\/\S*)?$/i.test(config.website)) {
      invalid.website = "Enter the company's website, such as https://www.example.com.";
    }
    if (isWorkday && !/^[a-z0-9-]+\.wd[0-9]+\.myworkdayjobs\.com$/.test(config.workday_host ?? "")) {
      invalid.host = "Enter a Workday hostname, such as tenant.wd1.myworkdayjobs.com.";
    }
    if (config.india_facet && !/^[a-fA-F0-9]{32}$/.test(config.india_facet)) {
      invalid.facet = "Enter a 32-character hexadecimal ID.";
    }
    setErrors(invalid);
    setRequestError(null);
    setSample(null);
    if (hasErrors(invalid)) return;

    const preview = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "preview";
    setPending(preview ? "preview" : "save");
    try {
      if (preview) {
        setSample(await onPreview(config));
      } else {
        await onSave(config);
        onClose();
      }
    } catch (error) {
      setRequestError(error);
    } finally {
      setPending(null);
    }
  }

  function field(name: Field, label: string, maxLength: number, placeholder?: string) {
    const id = "career-site-" + name;
    return (
      <FormField id={id} label={label} error={errors[name]}>
        <input
          {...a11y(id, errors[name])}
          name={name}
          maxLength={maxLength}
          placeholder={placeholder}
          className={inputClass(Boolean(errors[name]), INPUT_HEIGHT)}
        />
      </FormField>
    );
  }

  return (
    <Modal open title="Add a career site" description="Add a public Lever, Ashby, SmartRecruiters, Recruitee, Greenhouse or Workday board. New boards start paused."
      onClose={onClose} closeDisabled={pending !== null}>
      <form noValidate className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="career-site-provider" label="Provider">
            <SelectDropdown
              id="career-site-provider"
              ariaLabel="Provider"
              value={provider}
              options={providers}
              onChange={(value) => {
                if (isProvider(value)) setProvider(value);
                setSample(null);
                setErrors({});
                setRequestError(null);
              }}
            />
          </FormField>
          {field("company", "Company", 160)}
          {field("board", boardHints[provider].label, 120, boardHints[provider].placeholder)}
          {isWorkday && field("host", "Public Workday host", 253, "tenant.wd1.myworkdayjobs.com")}
          {isWorkday && field("facet", "India country facet ID (optional)", 32)}
          {field("website", "Company website (optional)", 255, "https://www.example.com")}
        </div>
        <p className="-mt-2 text-[12px] text-[#687182]">
          A company already on BharatPath with approved verification is never read or shown, matched by name and by website.
          Every city in India is read; postings outside India are left out.
        </p>
        <label className="flex items-start gap-2.5 rounded-lg border border-[#e5e8ee] bg-[#fafbfc] px-3 py-2.5 text-[13px] text-[#344054]">
          <input type="checkbox" name="publish_description" defaultChecked className="mt-0.5 size-4 shrink-0 accent-[#315c9f]" />
          Show the full job description on BharatPath (untick to send visitors to the company site for it)
        </label>
        {requestError ? <ErrorState error={requestError} fallback="The board request failed. Check the settings and try again." /> : null}
        {sample && (
          <div role="status" className="rounded-lg border border-[#e5e8ee] bg-[#fafbfc] p-3">
            <h3 className="text-[13px] font-semibold text-[#172033]">Import preview</h3>
            {sample.length ? (
              <ul className="mt-2 divide-y divide-[#e5e8ee]">
                {sample.map((entry) => (
                  <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]" key={entry.external_id}>
                    <div>
                      <p className="font-medium text-[#172033]">{entry.title}</p>
                      <p className="text-[12px] text-[#687182]">{entry.locations.join(" · ")}</p>
                    </div>
                    {entry.review_reason && <StatusBadge label="Review required" tone="warning" />}
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1 text-[13px] text-[#687182]">No India listings found in this preview.</p>}
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-[#e5e8ee] pt-4">
          <Button type="button" variant="ghost" disabled={pending !== null} onClick={onClose}>Cancel</Button>
          <Button type="submit" value="preview" variant="secondary" isLoading={pending === "preview"} disabled={pending !== null}>
            Preview import
          </Button>
          <Button type="submit" value="save" isLoading={pending === "save"} disabled={pending !== null}>Save board</Button>
        </div>
      </form>
    </Modal>
  );
}
