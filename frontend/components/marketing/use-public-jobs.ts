"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { externalJobSummarySchema, externalSalaryLabel, type ExternalJobSummary } from "@/features/jobs/external-job-summary";
import { formatPay, type MarketingJob } from "@/content/jobs";

const summarySchema = z.object({
  id: z.string().uuid(), title: z.string(), employer_name: z.string(),
  employer_type: z.string().nullable(), industry: z.string().nullable(),
  location: z.string().nullable(), work_mode: z.string().nullable(),
  experience_min_months: z.number().nullable(), job_type: z.string().nullable(),
  employment_type: z.string().nullable(), salary_period: z.string().nullable(),
  salary_min_minor: z.number().nullable(), salary_max_minor: z.number().nullable(),
  skills: z.array(z.string()), published_at: z.string().datetime({ offset: true }),
  ai_interview: z.enum(["AUDIO", "VIDEO"]).nullish(),
});
const pageSchema = z.object({ items: z.array(summarySchema), next_cursor: z.string().nullable() });

const LABELS: Record<string, string> = {
  ONSITE: "On-site", HYBRID: "Hybrid", REMOTE: "Remote", FULL_TIME: "Full-time",
  PART_TIME: "Part-time", INTERNSHIP: "Internship", CONTRACT: "Contract", FREELANCE: "Freelance",
  APPRENTICESHIP: "Apprenticeship", MSME: "MSME", STARTUP: "Startup", MNC: "Large enterprise",
  NGO: "Non-profit", PRIVATE_LIMITED: "Private limited company", PUBLIC_LIMITED: "Public limited company",
  IT_SOFTWARE: "IT & Software", HEALTHCARE: "Healthcare", MANUFACTURING: "Manufacturing",
};
function label(value: string | null) {
  if (!value) return "";
  return LABELS[value] ?? (value.includes("_") || value === value.toUpperCase()
    ? value.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, char => char.toUpperCase()) : value);
}
function listing(job: z.infer<typeof summarySchema>): MarketingJob {
  const months = job.experience_min_months;
  const from = (job.salary_min_minor ?? 0) / 100;
  const to = (job.salary_max_minor ?? 0) / 100;
  const period = job.salary_period || "MONTHLY";
  const divisor = period === "ANNUAL" ? 12 : period === "DAILY" ? 1 / 30 : period === "HOURLY" ? 1 / 208 : 1;
  const periodLabel = ({ ANNUAL: "a year", DAILY: "a day", HOURLY: "an hour", MONTHLY: "a month" } as Record<string, string>)[period] ?? "a month";
  const location = job.location?.split(",").map(part => part.trim()) ?? [];
  return {
    id: job.id, title: job.title, organisation: job.employer_name,
    orgSize: label(job.employer_type), industry: label(job.industry),
    city: location[0] || "Location not specified", state: location.slice(1).join(", "),
    mode: label(job.work_mode), type: label(job.employment_type === "APPRENTICESHIP" ? "APPRENTICESHIP" : job.job_type),
    experience: months === null ? "Not specified" : months === 0 ? "Fresher" : months <= 36 ? "1–3 years" : months <= 60 ? "3–5 years" : "5+ years",
    payFrom: from / divisor, payTo: to / divisor,
    salaryLabel: job.salary_min_minor === null || job.salary_max_minor === null ? "Not disclosed" : formatPay(from, to).replace("a month", periodLabel),
    skills: job.skills, publishedAt: job.published_at, isLive: true, aiInterview: Boolean(job.ai_interview),
    postedDaysAgo: Math.max(0, Math.floor((Date.now() - new Date(job.published_at).getTime()) / 86400000)),
  };
}

const externalPageSchema = z.object({
  items: z.array(externalJobSummarySchema),
  next_cursor: z.string().nullable(),
});

function externalListing(job: ExternalJobSummary): MarketingJob {
  const months = job.experience_min_years === null ? null : job.experience_min_years * 12;
  const experience = months === null ? "Not specified" : months === 0 ? "Fresher" : months <= 36 ? "1–3 years" : months <= 60 ? "3–5 years" : "5+ years";
  const pay = job.compensation;
  const period = pay?.period;
  const monthlyPay = period === "monthly" ? 1 : period === "annual" ? 1 / 12 : 0;
  const type = job.employment_type?.trim().replace(/[\s-]+/g, "_").toUpperCase() ?? null;
  return {
    id: job.id,
    title: job.title,
    organisation: job.company,
    orgSize: "",
    industry: "",
    city: job.locations.join(" · ") || "Location not specified",
    state: "",
    mode: label(job.work_mode?.toUpperCase().replace(/[\s-]/g, "") ?? null),
    type: label(type),
    experience,
    payFrom: (pay?.minimum_minor ?? 0) * monthlyPay / 100,
    payTo: (pay?.maximum_minor ?? 0) * monthlyPay / 100,
    salaryLabel: externalSalaryLabel(job),
    skills: job.skills,
    external: true,
    isLive: true,
    publishedAt: job.posted_at ?? undefined,
    postedLabelOverride: job.posted_label ?? undefined,
    postedDaysAgo: job.posted_at
      ? Math.max(0, Math.floor((Date.now() - new Date(job.posted_at).getTime()) / 86400000))
      : Number.MAX_SAFE_INTEGER,
  };
}

function distinct(jobs: MarketingJob[]) {
  return Array.from(new Map(jobs.map(job => [(job.external ? "external:" : "native:") + job.id, job])).values());
}

async function loadPages<T>(
  endpoint: string,
  parse: (json: unknown) => { items: T[]; next_cursor: string | null },
  signal: AbortSignal,
  onPage: (items: T[]) => void,
) {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const response: Response = await fetch(endpoint + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""), {
      signal, cache: "no-store",
    });
    if (!response.ok) throw new Error("Jobs are temporarily unavailable. Please try again.");
    const page = parse(await response.json());
    items.push(...page.items);
    onPage(items);
    cursor = page.next_cursor;
    if (cursor && seen.has(cursor)) throw new Error("Unable to load jobs. Please try again.");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}

export function usePublicJobs({ includeExternal = false } = {}) {
  const [jobs, setJobs] = useState<MarketingJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [partialError, setPartialError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      setPartialError(false);
      setJobs([]);
      try {
        // Shown as each page arrives: a visitor does not wait for the last one.
        let native: MarketingJob[] = [];
        let company: MarketingJob[] = [];
        const show = () => {
          if (controller.signal.aborted || !(native.length + company.length)) return;
          setJobs(distinct([...native, ...company]));
          setLoading(false);
        };
        const [regular, external] = await Promise.allSettled([
          loadPages("/api/public/jobs", pageSchema.parse, controller.signal, (items) => { native = items.map(listing); show(); }),
          includeExternal
            ? loadPages("/api/public/external-jobs", externalPageSchema.parse, controller.signal, (items) => { company = items.map(externalListing); show(); })
            : Promise.resolve([]),
        ]);
        if (regular.status === "rejected" && external.status === "rejected") throw regular.reason;
        if (regular.status === "rejected" && !includeExternal) throw regular.reason;
        if (controller.signal.aborted) return;
        const items = [
          ...(regular.status === "fulfilled" ? regular.value.map(listing) : []),
          ...(external.status === "fulfilled" ? external.value.map(externalListing) : []),
        ];
        const partial = regular.status === "rejected" || external.status === "rejected";
        if (partial && !items.length) throw new Error("Jobs are temporarily unavailable. Please try again.");
        setJobs(distinct(items));
        setPartialError(partial);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error && !(cause instanceof z.ZodError) ? cause.message : "Unable to load jobs. Please try again.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, includeExternal]);
  return { jobs, loading, error, partialError, retry: () => setAttempt(value => value + 1) };
}
