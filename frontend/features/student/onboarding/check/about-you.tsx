"use client";

import { useState } from "react";

import type { StructuredResume } from "@/components/resume/structured-resume";
import { PhoneNumberInput } from "@/components/ui/phone-number-input";
import { Labelled, PAIR, PlaceBox, TextBox } from "@/features/student/career/entry-parts";
import { ListSection } from "@/features/student/career/more-sections";
import type { EntryRow } from "@/lib/career/quickResume";
import { fieldClass } from "../components/ui";

type Contacts = StructuredResume["contacts"];
const LINKS: ReadonlyArray<readonly [Exclude<keyof Contacts, "email" | "phone" | "others">, string]> = [
  ["linkedin", "LinkedIn"], ["github", "GitHub"], ["website", "Portfolio / website"], ["behance", "Behance"], ["instagram", "Instagram"], ["tiktok", "TikTok"],
  ["pinterest", "Pinterest"], ["x_twitter", "X / Twitter"], ["medium", "Medium"], ["dev_to", "DEV Community"], ["stack_overflow", "Stack Overflow"],
];
const USUAL_LINKS = 3;

export function AboutYou({ content, patch, nameError }: {
  content: StructuredResume;
  patch: (values: Partial<StructuredResume>) => void;
  nameError?: string;
}) {
  const [allLinks, setAllLinks] = useState(false);
  const contacts = (content.contacts ?? {}) as Partial<Contacts>;
  const setContact = (values: Partial<Contacts>) => patch({ contacts: { ...contacts, ...values } as Contacts });
  return (
    <>
      <div className={PAIR}>
        <TextBox label="Full name" name="full_name" value={content.full_name ?? ""} onChange={(full_name) => patch({ full_name })} error={nameError}
          autoCapitalize="words" autoCorrect="off" autoComplete="name" maxLength={200} />
        <TextBox label="Headline" optional value={content.headline ?? ""} onChange={(headline) => patch({ headline })} placeholder="e.g. Sales executive with 2 years in retail" />
        <PlaceBox label="City" value={content.location ?? ""} onChange={(location) => patch({ location })} />
      </div>
      <TextBox label="About you in a few lines" optional multiline value={content.summary ?? ""} onChange={(summary) => patch({ summary })} />
      <div className={PAIR}>
        <TextBox label="Email" value={contacts.email ?? ""} onChange={(email) => setContact({ email })} inputMode="email" autoCapitalize="none" autoCorrect="off" autoComplete="email" />
        <Labelled label="Phone number">
          {({ id, invalid, describedBy }) => <PhoneNumberInput id={id} variant="student" value={contacts.phone ?? ""} onChange={(phone) => setContact({ phone })} ariaLabel="Phone number" ariaInvalid={invalid} ariaDescribedBy={describedBy} inputClassName={fieldClass} />}
        </Labelled>
        {LINKS.filter(([key], index) => allLinks || index < USUAL_LINKS || contacts[key]).map(([key, label]) => (
          <TextBox key={key} label={label} value={contacts[key] ?? ""} onChange={(value) => setContact({ [key]: value })} placeholder={label} maxLength={500} inputMode="url" autoCapitalize="none" autoCorrect="off" />
        ))}
      </div>
      {!allLinks && (
        <button type="button" onClick={() => setAllLinks(true)}
          className="inline-flex min-h-11 cursor-pointer items-center self-start rounded-lg text-[14px] font-semibold text-[#5F4DB2] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]">
          More links
        </button>
      )}
      {(allLinks || Boolean(contacts.others?.length)) && (
        <ListSection section="contact_links" items={(contacts.others ?? []) as unknown as EntryRow[]} onChange={(others) => setContact({ others: others as unknown as Contacts["others"] })} />
      )}
    </>
  );
}
