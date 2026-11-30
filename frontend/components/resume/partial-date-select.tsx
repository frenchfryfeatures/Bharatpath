"use client";

import { AppSelect } from "@/components/ui/app-select";
import { formatResumeDate, parseResumeDate, resumeDateDays, resumeDateMonths, resumeDateYears } from "@/lib/resume/resume-date";

const years = [{ value: "", label: "Year" }, ...resumeDateYears.map(year => ({ value: year, label: year }))];
const months = [{ value: "", label: "Month" }, ...resumeDateMonths.map(month => ({ ...month, label: month.label.slice(0, 3) }))];

interface PartialDateSelectProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  variant?: "student" | "student-compact";
}

export function PartialDateSelect({
  label, value, onChange, invalid = false, describedBy, disabled = false, variant = "student",
}: Readonly<PartialDateSelectProps>) {
  const { year, month, day } = parseResumeDate(value) ?? { year: "", month: "", day: "" };
  const days = [{ value: "", label: "Day" }, ...resumeDateDays(year, month)];
  const shared = {
    ariaInvalid: invalid,
    ariaDescribedBy: describedBy,
    variant,
    menuPlacement: "auto" as const,
    portal: true,
    className: "min-w-0 [&>button]:h-[42px] [&>button]:min-w-0 [&>button]:px-2 [&>button>span]:text-[13px]",
  };

  return (
    <div className="grid min-w-0 grid-cols-3 gap-1.5">
      <AppSelect {...shared} value={year} onChange={next => onChange(formatResumeDate(next, month, day))}
        options={years} placeholder="Year" ariaLabel={label + " year"} disabled={disabled}
        searchable searchPlaceholder="Search year" scrollToSelectedOnOpen />
      <AppSelect {...shared} value={month} onChange={next => onChange(formatResumeDate(year, next, day))}
        options={months} placeholder="Month" ariaLabel={label + " month"} disabled={disabled || !year} />
      <AppSelect {...shared} value={day} onChange={next => onChange(formatResumeDate(year, month, next))}
        options={days} placeholder="Day" ariaLabel={label + " day (optional)"} disabled={disabled || !month} />
    </div>
  );
}
