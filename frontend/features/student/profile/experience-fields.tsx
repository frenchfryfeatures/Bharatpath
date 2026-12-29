"use client";

import { AppSelect } from "@/components/ui/app-select";
import { PAIR, SELECT, selectClass } from "@/features/student/career/entry-parts";
import type { CareerDetails } from "./career-api";
import { NamedBox } from "./detail-box";

const keys = ["experience_years", "experience_months"] as const;
const optionsOf = (count: number, one: string) => Array.from({ length: count }, (_, value) => ({
  value: String(value), label: value === 50 ? "50+ years" : `${value} ${one}${value === 1 ? "" : "s"}`,
}));
const OPTIONS = { experience_years: optionsOf(51, "year"), experience_months: optionsOf(12, "month") };

/** Years and months of work, one answer in two boxes. */
export function ExperienceFields({ details, errors, needed, onChange }: {
  details: CareerDetails;
  errors: Record<string, string>;
  needed: boolean;
  onChange: (key: typeof keys[number], value: number) => void;
}) {
  return (
    <div className={`${PAIR} sm:col-span-2`}>
      {keys.map((key) => {
        const years = key === "experience_years";
        return (
          <NamedBox key={key} name={key} label={years ? "Total work experience" : "Months"} required={years} needed={years && needed} plain={!years} error={errors[key]}>
            {({ id, invalid, describedBy }) => (
              <AppSelect {...SELECT} id={id} className={selectClass(invalid)} value={String(Math.min(years ? 50 : 11, Number(details[key] ?? 0)))} options={OPTIONS[key]} searchable={years}
                ariaLabel={years ? "Total work experience in years" : "Additional months of experience"} ariaInvalid={invalid} ariaDescribedBy={describedBy} onChange={(value) => onChange(key, Number(value))} />
            )}
          </NamedBox>
        );
      })}
    </div>
  );
}
