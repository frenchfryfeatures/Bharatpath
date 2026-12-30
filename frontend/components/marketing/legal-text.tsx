import { Fragment } from "react";

import Link from "@/components/marketing/marketing-link";
import { COMPANY } from "@/lib/legal/company";
import { PARTS, type Section } from "@/lib/legal/terms";
import { CONTACT_EMAIL } from "@/lib/site";

const BLANKS: Record<keyof typeof COMPANY, string> = {
  company: "Registered company name",
  cin: "CIN",
  address: "registered office address",
  phone: "phone number",
  grievanceName: "name",
  grievanceEmail: "email address",
  city: "city",
  publishedOn: "publishing date",
};

const SECTIONS = PARTS.flatMap((part) => part.sections);
export const sectionNumber = (key: string) => SECTIONS.findIndex((section) => section.key === key) + 1;
export const sectionByKey = (key: string) => SECTIONS[sectionNumber(key) - 1];

const LINK = "text-purple underline";

/** A company detail, or its name highlighted while it is still blank. */
export function Detail({ field }: { field: keyof typeof COMPANY }) {
  if (COMPANY[field]) return <>{COMPANY[field]}</>;
  return <mark className="rounded bg-gold-soft px-1">[{BLANKS[field]}]</mark>;
}

export function Email() {
  return <a className={LINK} href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}

/** A sentence from the Terms with its braces filled in. */
export function LegalText({ children }: { children: string }) {
  return children.split(/(\{[\w:]+\})/).map((part, i) => {
    const name = /^\{([\w:]+)\}$/.exec(part)?.[1];
    if (!name) return <Fragment key={i}>{part}</Fragment>;
    if (name === "email") return <Email key={i} />;
    const [kind, key] = name.split(":");
    if (!key) return <Detail key={i} field={name as keyof typeof COMPANY} />;
    return (
      <Link key={i} className={LINK} href={`/terms#${key}`}>
        {kind === "Ref" ? "Section" : "section"} {sectionNumber(key)}
      </Link>
    );
  });
}

function GrievanceOfficer() {
  const rows: [string, React.ReactNode][] = [
    ["Name", <Detail key="n" field="grievanceName" />],
    ["Position", "Grievance Officer"],
    ["Email", <Detail key="e" field="grievanceEmail" />],
    ["Phone", <Detail key="p" field="phone" />],
    ["Address", <Detail key="a" field="address" />],
  ];
  return (
    <dl className="mt-3 rounded-[20px] bg-sand p-5">
      {rows.map(([label, value]) => (
        <div key={label} className="flex gap-4 py-1">
          <dt className="w-20 shrink-0 font-medium">{label}</dt>
          <dd className="min-w-0 break-words text-muted">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A section's clauses, numbered "21.1" when it is given its number. */
export function Clauses({ section, number }: { section: Section; number?: number }) {
  return section.clauses.map((entry, i) => {
    const clause = typeof entry === "string" ? { text: entry } : entry;
    return (
      <div key={i} className="mt-3 flex gap-3">
        {number !== undefined && <span className="w-11 shrink-0 tabular-nums text-muted">{number}.{i + 1}</span>}
        <div className="min-w-0 flex-1">
          <p><LegalText>{clause.text}</LegalText></p>
          {clause.list && (
            <ul className="mt-2">
              {clause.list.map((item) => <li key={item}><LegalText>{item}</LegalText></li>)}
            </ul>
          )}
          {clause.officer && <GrievanceOfficer />}
        </div>
      </div>
    );
  });
}
