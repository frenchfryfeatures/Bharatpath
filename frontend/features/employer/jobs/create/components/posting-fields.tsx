"use client";
import { useState, useRef } from "react";
import { AppSelect } from "@/components/ui/app-select";
import { educationPath } from "@/features/student/profile/education-state";
import { educationOptionsApi } from "@/features/student/profile/education-field";
import {
  Field,
  TextInput,
  TagInput,
  SelectInput,
  CheckboxRow,
  inputClasses,
} from "./job-form-fields";
import type { Posting } from "@/features/jobs/posting";
import type { CreateJobFormValues } from "../types";

const perks = [
  "PF",
  "ESI",
  "Health insurance",
  "Life insurance",
  "Accident insurance",
  "Paid leave",
  "Parental leave",
  "Medical allowance",
  "Flexible working hours",
  "Weekly payout",
  "Overtime pay",
  "Joining bonus",
  "Annual bonus",
  "Travel reimbursement",
  "Petrol allowance",
  "Mobile allowance",
  "Internet allowance",
  "Laptop",
  "Food / meals",
  "Accommodation",
  "Five-day week",
  "One-way cab",
  "Two-way cab",
];
/** The server keeps this many in all, chosen and typed together. */
const MAX_BENEFITS = 30;
const assets = [
  "Two-wheeler",
  "Four-wheeler",
  "Driving licence",
  "Smartphone",
  "Laptop / desktop",
  "Reliable internet",
];
const roles = [
  [
    "Accountant",
    "Finance",
    "Accounting & Taxation",
    "Tally,GST,Excel,Accounting",
    "B.Com,M.Com,CA Inter",
    "Accounting,Finance,Taxation",
  ],
  [
    "Software Engineer",
    "Engineering",
    "Software development",
    "Git,SQL,Python,JavaScript",
    "B.Tech,B.E.,MCA",
    "Computer Science,Information Technology",
  ],
  [
    "Data Analyst",
    "Analytics",
    "Data analytics",
    "SQL,Excel,Power BI,Python",
    "B.Sc,B.Tech",
    "Statistics,Data Science",
  ],
  [
    "Sales Executive",
    "Sales",
    "Field sales",
    "Negotiation,CRM,Lead generation",
    "BBA,MBA",
    "Marketing,Sales",
  ],
  [
    "Delivery Executive",
    "Operations",
    "Logistics",
    "Navigation,Customer service",
    "Class 10",
    "",
  ],
  [
    "Customer Support",
    "Support",
    "Customer service",
    "Communication,CRM,Problem solving",
    "B.A.,B.Com",
    "",
  ],
  [
    "HR Executive",
    "Human resources",
    "Recruitment",
    "Recruiting,Onboarding,Excel",
    "MBA,BBA",
    "Human Resources",
  ],
  [
    "Marketing Executive",
    "Marketing",
    "Digital marketing",
    "SEO,Google Analytics,Social media",
    "BBA,MBA",
    "Marketing",
  ],
  [
    "Graphic Designer",
    "Design",
    "Visual design",
    "Figma,Photoshop,Illustrator",
    "B.Des",
    "Visual Communication",
  ],
];
export const titles = roles.map((v) => v[0]);
export function suggestions(title: string) {
  const words = title
    .toLowerCase()
    .split(/\W+/)
    .filter(
      (w) => w.length >= 3 && !["executive", "senior", "junior"].includes(w),
    );
  const found = roles.find((row) =>
    words.some((w) => row[0].toLowerCase().includes(w)),
  );
  return {
    department: found?.[1],
    category: found?.[2],
    skills: found?.[3].split(",") || [],
    degrees: found?.[4].split(",") || [],
    subjects: found?.[5].split(",").filter(Boolean) || [],
  };
}
type Props = { p: Posting; patch: (changes: Partial<Posting>) => void };
const chip = "rounded-full border px-3 py-1.5 text-xs font-semibold";
export function Chips({
  options,
  values,
  change,
  max = 20,
}: {
  options: string[];
  values: string[];
  change: (v: string[]) => void;
  max?: number;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {Array.from(new Set([...options, ...values]))
        .filter(Boolean)
        .map((v) => {
          const active = values.includes(v);
          return (
            <button
              type="button"
              key={v}
              aria-pressed={active}
              disabled={!active && values.length >= max}
              className={
                chip +
                (active
                  ? " border-blue-600 bg-blue-50 text-blue-800"
                  : " border-slate-300 bg-white text-slate-600 hover:border-blue-500 disabled:opacity-50")
              }
              onClick={() =>
                change(active ? values.filter((x) => x !== v) : [...values, v])
              }
            >
              {v} {active ? "×" : "+"}
            </button>
          );
        })}
    </div>
  );
}
function Numeric({
  label,
  value,
  onChange,
  max = 100000,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  max?: number;
}) {
  return (
    <Field label={label}>
      <input
        aria-label={label}
        className={inputClasses}
        type="number"
        min={0}
        max={max}
        value={value ?? ""}
        onChange={(e) =>
          onChange(
            e.target.value === ""
              ? null
              : Math.min(max, Math.max(0, Math.floor(+e.target.value))),
          )
        }
      />
    </Field>
  );
}
function Time({
  label,
  value,
  change,
}: {
  label: string;
  value: string | null;
  change: (v: string | null) => void;
}) {
  return (
    <Field label={label}>
      <input
        aria-label={label}
        className={inputClasses}
        type="time"
        value={value ?? ""}
        onChange={(e) => change(e.target.value || null)}
      />
    </Field>
  );
}
export function Schedule({ p, patch }: Props) {
  return (
    <>
      <Numeric
        label="Working days per week"
        value={p.working_days}
        max={7}
        onChange={(v) => patch({ working_days: v })}
      />
      <Field label="Weekly days off">
        <TextInput
          placeholder="Sunday, weekends or rotating"
          value={p.weekly_off}
          onChange={(weekly_off) => patch({ weekly_off })}
        />
      </Field>
      <Time
        label="Shift starts"
        value={p.schedule_start}
        change={(schedule_start) => patch({ schedule_start })}
      />
      <Time
        label="Shift ends"
        value={p.schedule_end}
        change={(schedule_end) => patch({ schedule_end })}
      />
      <CheckboxRow
        checked={p.flexible}
        label="Flexible hours"
        onChange={(flexible) => patch({ flexible })}
      />
    </>
  );
}
export function PayExtras({
  p,
  patch,
  values,
  benefits,
}: { values: CreateJobFormValues; benefits: (v: string[]) => void } & Props) {
  const { compensation, content } = values.details;
  const variable = ["FIXED_PLUS_VARIABLE", "INCENTIVE_ONLY"].includes(
    compensation.salary_type,
  );
  const high = Number(values.salaryMax);
  const chosen = content.benefits.filter((v) => perks.includes(v));
  const annual =
    high *
    { MONTHLY: 12, DAILY: 260, ANNUAL: 1, HOURLY: 2080, "": 1 }[
      compensation.period
    ];
  return (
    <>
      {variable && (
        <>
          <Numeric
            label="Minimum incentive (₹ per pay period)"
            value={
              p.incentive_min_minor === null
                ? null
                : p.incentive_min_minor / 100
            }
            max={21474836}
            onChange={(n) =>
              patch({ incentive_min_minor: n === null ? null : n * 100 })
            }
          />
          <Numeric
            label="Maximum incentive (₹ per pay period)"
            value={
              p.incentive_max_minor === null
                ? null
                : p.incentive_max_minor / 100
            }
            max={21474836}
            onChange={(n) =>
              patch({ incentive_max_minor: n === null ? null : n * 100 })
            }
          />
          <Field label="How are incentives calculated?" wide>
            <TextInput
              value={p.incentive_basis}
              onChange={(incentive_basis) => patch({ incentive_basis })}
              placeholder="For example, 5% of completed sales"
            />
          </Field>
          {!!p.incentive_max_minor && (
            <p className="col-span-full text-sm text-blue-900">
              Maximum potential earnings per pay period ₹
              {(high + p.incentive_max_minor / 100).toLocaleString("en-IN")}.
              Incentives are variable.
            </p>
          )}
        </>
      )}
      {!!high && (annual < 36000 || annual > 20000000) && (
        <p className="col-span-full text-sm text-amber-800">
          Check the pay period. The maximum works out to ₹
          {annual.toLocaleString("en-IN")} per year.
        </p>
      )}
      <Field label="Benefits and perks" wide>
        <Chips
          options={perks}
          values={content.benefits}
          change={benefits}
          max={MAX_BENEFITS}
        />
      </Field>
      <Field label="Add custom benefits" wide>
        <TagInput
          value={content.benefits.filter((v) => !perks.includes(v))}
          ariaLabel="Custom benefits"
          placeholder="Type a benefit and press Enter"
          max={Math.min(10, MAX_BENEFITS - chosen.length)}
          onChange={(v) => benefits([...chosen, ...v])}
        />
      </Field>
      <Field
        label="Must applicants pay any joining, registration, training fee or deposit?"
        required
        wide
      >
        <div className="flex gap-2">
          {[false, true].map((v) => (
            <button
              type="button"
              key={String(v)}
              aria-pressed={p.candidate_fee === v}
              className={
                chip +
                (p.candidate_fee === v
                  ? " border-blue-600 bg-blue-50 text-blue-800"
                  : " border-slate-300")
              }
              onClick={() => patch({ candidate_fee: v })}
            >
              {v ? "Yes" : "No"}
            </button>
          ))}
        </div>
        {p.candidate_fee && (
          <p className="mt-2 text-sm text-amber-800">
            Saving sends this declaration to BharatPath support for review. Jobs
            requiring payment cannot be published.
          </p>
        )}
      </Field>
    </>
  );
}
export function Degrees({ p, patch, title }: Props & { title: string }) {
  const [level, setLevel] = useState(""),
    [course, setCourse] = useState(""),
    [subject, setSubject] = useState("");
  const useOptions = educationOptionsApi.useGetEducationOptionsQuery;
  const levels =
    useOptions(educationPath("highest_qualification", "")).currentData?.items ??
    [];
  const courses =
    useOptions(educationPath("course", level), { skip: !level }).currentData
      ?.items ?? [];
  const subjects =
    useOptions(educationPath("specialization", course), { skip: !course })
      .currentData?.items ?? [];
  const { degrees, subjects: related } = suggestions(title);
  const name = courses.find((x) => x.id === course)?.name;
  const item = [name, subjects.find((x) => x.id === subject)?.name]
    .filter(Boolean)
    .join(" · ");
  const opts = (items: typeof levels) =>
    items.map((v) => ({ label: v.name, value: v.id }));
  return (
    <>
      <Field
        label="Acceptable degrees and specialisations"
        hint="Add up to ten alternatives. Applicants can meet any one of them."
        wide
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          <AppSelect
            variant="employer"
            ariaLabel="Qualification level"
            placeholder="Level"
            searchable
            options={opts(levels)}
            value={level}
            onChange={(v) => {
              setLevel(v);
              setCourse("");
              setSubject("");
            }}
            portal
          />
          <AppSelect
            variant="employer"
            ariaLabel="Degree"
            placeholder="Degree"
            searchable
            options={opts(courses)}
            value={course}
            onChange={(v) => {
              setCourse(v);
              setSubject("");
            }}
            portal
            disabled={!level}
          />
          <AppSelect
            variant="employer"
            ariaLabel="Specialisation"
            placeholder="Any specialisation"
            searchable
            options={[
              { label: "Any specialisation", value: "all" },
              ...opts(subjects),
            ]}
            value={subject}
            onChange={setSubject}
            portal
            disabled={!course}
          />
        </div>
        <button
          type="button"
          className={chip + " mb-3 text-blue-800 disabled:opacity-40"}
          disabled={!name || p.degrees.length >= 10 || p.degrees.includes(item)}
          onClick={() => patch({ degrees: [...p.degrees, item] })}
        >
          + Add {item || "degree"}
        </button>
        <Chips
          options={[...degrees, ...related.map((v) => degrees[0] + " · " + v)]}
          values={p.degrees}
          change={(degrees) => patch({ degrees })}
          max={10}
        />
      </Field>
    </>
  );
}
export function Requirements({ p, patch }: Props) {
  const [language, setLanguage] = useState(""),
    [abilities, setAbilities] = useState<string[]>(["Speak"]),
    [level, setLevel] = useState("Conversational");
  const option = (v: string) => ({ value: v, label: v });
  return (
    <>
      <Field label="English proficiency">
        <SelectInput
          ariaLabel="English proficiency"
          options={[
            "None required",
            "Basic",
            "Conversational",
            "Good",
            "Fluent",
          ].map(option)}
          value={p.english}
          onChange={(english) => patch({ english })}
        />
      </Field>
      <Numeric
        label="Relevant experience (months)"
        value={p.relevant_months}
        max={600}
        onChange={(relevant_months) => patch({ relevant_months })}
      />
      <Field label="Preferred candidate industries" wide>
        <TagInput
          value={p.industries}
          max={10}
          ariaLabel="Candidate industries"
          placeholder="Type an industry and press Enter"
          onChange={(industries) => patch({ industries })}
        />
      </Field>
      <Field label="Regional language proficiency" wide>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput
            placeholder="Language"
            maxLength={32}
            value={language}
            onChange={setLanguage}
          />
          <SelectInput
            ariaLabel="Proficiency"
            value={level}
            options={["Basic", "Conversational", "Fluent"].map(option)}
            onChange={setLevel}
          />
          <Chips
            values={abilities}
            options={["Speak", "Read", "Write"]}
            change={setAbilities}
          />
          <button
            type="button"
            className={chip + " text-blue-800 disabled:opacity-40"}
            disabled={
              !language.trim() || !abilities.length || p.languages.length >= 20
            }
            onClick={() => {
              patch({
                languages: [
                  ...new Set([
                    ...p.languages,
                    language.trim() +
                      " · " +
                      level +
                      " · " +
                      abilities.join(", "),
                  ]),
                ],
              });
              setLanguage("");
            }}
          >
            + Add language
          </button>
          <Chips
            values={p.languages}
            options={[]}
            change={(languages) => patch({ languages })}
          />
        </div>
      </Field>
      <Field label="Candidate must have" wide>
        <Chips
          values={p.equipment}
          options={assets}
          change={(equipment) =>
            patch({
              equipment,
              supplied: p.supplied.filter((x) => !equipment.includes(x)),
            })
          }
        />
        <TagInput
          value={p.equipment.filter((v) => !assets.includes(v))}
          ariaLabel="Other equipment"
          placeholder="Add other required equipment"
          max={10}
          onChange={(other) =>
            patch({
              equipment: [
                ...p.equipment.filter((v) => assets.includes(v)),
                ...other,
              ],
            })
          }
        />
      </Field>
      <Field label="Provided by the employer" wide>
        <Chips
          values={p.supplied}
          options={assets.filter((v) => v !== "Driving licence")}
          change={(supplied) =>
            patch({
              supplied,
              equipment: p.equipment.filter((x) => !supplied.includes(x)),
            })
          }
        />
      </Field>
    </>
  );
}
export function Interviews({ p, patch, city }: Props & { city: string }) {
  const [first, start] = useState(""),
    [last, end] = useState("");
  const [today] = useState(() =>
    new Date(Date.now() + 19800000).toISOString().slice(0, 10),
  );
  const add = () => {
    const dates = new Set(p.walk_dates);
    for (
      let time = Date.parse(first);
      time <= Date.parse(last || first) && dates.size < 60;
      time += 86400000
    )
      dates.add(new Date(time).toISOString().slice(0, 10));
    patch({ walk_dates: [...dates].sort() });
    start("");
    end("");
  };
  return (
    <>
      <Field label="Interview methods" wide>
        <Chips
          options={["In person", "Video", "Phone", "Walk-in"]}
          values={p.interviews}
          change={(interviews) => patch({ interviews })}
        />
      </Field>
      {p.interviews.includes("Walk-in") && (
        <>
          <Field
            label="Public walk-in venue"
            wide
            required
            hint="All applicants can see this address. Use a public meeting point for a private office."
          >
            <TextInput
              value={p.venue}
              onChange={(venue) => patch({ venue })}
              maxLength={500}
            />
            {p.address_public && p.address && (
              <button
                className="mt-1 text-sm text-blue-800"
                type="button"
                onClick={() =>
                  patch({
                    venue: [p.unit, p.address, city, p.pin]
                      .filter(Boolean)
                      .join(", "),
                  })
                }
              >
                Use office address
              </button>
            )}
          </Field>
          <Field label="Walk-in date" required>
            <input
              className={inputClasses}
              type="date"
              min={today}
              value={first}
              onChange={(e) => start(e.target.value)}
            />
          </Field>
          <Field label="Through (optional)">
            <input
              className={inputClasses}
              type="date"
              min={first || today}
              value={last}
              onChange={(e) => end(e.target.value)}
            />
          </Field>
          <div className="col-span-full space-y-2">
            <button
              type="button"
              className={chip + " text-blue-800 disabled:opacity-50"}
              onClick={add}
              disabled={
                !first ||
                first < today ||
                (!!last && last < first) ||
                p.walk_dates.length >= 60
              }
            >
              + Add dates (up to 60)
            </button>
            <Chips
              options={[]}
              values={p.walk_dates}
              change={(walk_dates) => patch({ walk_dates })}
            />
          </div>
          <Time
            label="Starts (IST)"
            value={p.walk_start}
            change={(walk_start) => patch({ walk_start })}
          />
          <Time
            label="Ends (IST)"
            value={p.walk_end}
            change={(walk_end) => patch({ walk_end })}
          />
          <Field
            label="Ask for at reception"
            hint="Enter a public name or team only"
          >
            <TextInput
              value={p.contact}
              onChange={(contact) => patch({ contact })}
            />
          </Field>
          <Numeric
            label="Maximum attendees per day"
            value={p.capacity}
            onChange={(capacity) => patch({ capacity })}
          />
          <Field label="Documents to bring" wide>
            <TagInput
              value={p.documents}
              onChange={(documents) => patch({ documents })}
              max={20}
              ariaLabel="Documents"
              placeholder="Add a document and press Enter"
            />
          </Field>
          <Field label="Arrival instructions" wide>
            <TextInput
              maxLength={500}
              value={p.instructions}
              onChange={(instructions) => patch({ instructions })}
            />
          </Field>
          <CheckboxRow
            label="Advance registration required"
            checked={p.registration}
            onChange={(registration) => patch({ registration })}
            hint="Include registration instructions above."
          />
        </>
      )}
    </>
  );
}
export function DescriptionEditor({
  text,
  change,
  disabled,
}: {
  text: string;
  change: (v: string) => void;
  disabled: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const format = (marker: string, inline: boolean) => {
    const el = ref.current;
    if (!el) return;
    const a = el.selectionStart,
      b = el.selectionEnd;
    const i = inline ? a : text.lastIndexOf("\n", a - 1) + 1;
    const selected = text.slice(i, b) || "Text";
    const part = inline
      ? marker + selected + marker
      : selected
          .split("\n")
          .map(
            (line, n) =>
              (marker === "1. " ? String(n + 1) + ". " : marker) + line,
          )
          .join("\n");
    if (text.length + part.length - (b - i) > 20000) return;
    change(text.slice(0, i) + part + text.slice(b));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(
        i + marker.length,
        i + part.length - (inline ? marker.length : 0),
      );
    });
  };
  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 focus-within:border-blue-500">
      <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50 p-2">
        {["Heading", "Bold", "Italic", "Underline", "Bullets", "Numbered"].map(
          (label, i) => (
            <button
              type="button"
              disabled={disabled}
              key={label}
              className="rounded px-2 py-1 text-xs font-semibold hover:bg-blue-100"
              onClick={() =>
                format(["## ", "**", "*", "__", "- ", "1. "][i], i > 0 && i < 4)
              }
            >
              {label}
            </button>
          ),
        )}
      </div>
      <textarea
        aria-label="Job description"
        ref={ref}
        className="min-h-44 w-full resize-y p-4 text-sm outline-none"
        value={text}
        maxLength={20000}
        disabled={disabled}
        onChange={(e) => change(e.target.value)}
        placeholder="Describe the work, team and expectations."
      />
      <p className="px-4 pb-3 text-right text-xs text-slate-500">
        {text.length.toLocaleString()} / 20,000 · Use Preview to check
        formatting
      </p>
    </div>
  );
}
