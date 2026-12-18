import { z } from "zod";

export const externalJobSummarySchema = z.object({
  exposure_id:z.uuid().optional(), fit_reasons:z.array(z.string()).optional(),match_band:z.string().optional(),
  id: z.uuid(),
  provider: z.enum(["workday", "greenhouse", "lever", "ashby", "smartrecruiters", "recruitee"]),
  title: z.string(),
  company: z.string(),
  locations: z.array(z.string()),
  work_mode: z.string().nullable(),
  employment_type: z.string().nullable(),
  experience_min_years: z.number().nullable(),
  posted_at: z.string().nullable(),
  posted_label: z.string().nullable(),
  /** When the company stops taking applications; null when it gave no date. */
  valid_through: z.string().nullable().optional(),
  skills: z.array(z.string()),
  compensation: z.object({
    currency: z.literal("INR"),
    minimum_minor: z.number().nullable(),
    maximum_minor: z.number().nullable(),
    period: z.string().nullable(),
  }).nullable(),
});

export type ExternalJobSummary = z.infer<typeof externalJobSummarySchema>;

export function externalSalaryLabel(job: ExternalJobSummary) {
  const pay = job.compensation;
  if (!pay || (pay.minimum_minor === null && pay.maximum_minor === null)) return "Not disclosed";
  const money = (amount: number) => "₹" + (amount / 100).toLocaleString("en-IN");
  const min = pay.minimum_minor;
  const max = pay.maximum_minor;
  const amount = min !== null && max !== null
    ? min === max ? money(min) : money(min) + "–" + money(max)
    : min !== null ? "From " + money(min) : "Up to " + money(max!);
  const period = ({ annual: "year", monthly: "month", daily: "day", hourly: "hour" } as Record<string, string>)[pay.period ?? ""];
  return period ? amount + " / " + period : amount;
}
