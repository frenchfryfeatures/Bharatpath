"use client";

import { AppSelect } from "@/components/ui/app-select";
import { Labelled, PAIR, SELECT, TextBox, selectClass } from "@/features/student/career/entry-parts";
import type { CareerDetails, CareerField } from "@/features/student/profile/career-api";

/** What the profile still lacks and no resume says. Kept on this page, and sent as they go on. */
export function FewMoreDetails({ fields, details, onChange }: { fields: CareerField[]; details: CareerDetails; onChange: (values: CareerDetails) => void }) {
  return (
    <div className={PAIR}>
      {fields.map(({ key, label, type, options }) => {
        const value = String(details[key] ?? "");
        const isNumber = type === "number";
        const set = (next: string) => onChange({
          [key]: isNumber && next ? Number(next) : next,
          ...(key === "annual_salary" ? { annual_salary_currency: next ? "INR" : "" } : {}),
        });
        if (options.length) return (
          <Labelled key={key} label={label} name={key}>
            {({ id }) => <AppSelect {...SELECT} id={id} className={selectClass()} value={value} options={options} placeholder="Choose one" ariaLabel={label} onChange={set} />}
          </Labelled>
        );
        return (
          <TextBox key={key} label={key === "annual_salary" ? "Yearly salary in rupees" : label} name={key} value={value} inputMode={isNumber ? "numeric" : undefined}
            maxLength={isNumber ? 9 : 200} onChange={(typed) => set(isNumber ? typed.replace(/\D/g, "") : typed)} />
        );
      })}
    </div>
  );
}
