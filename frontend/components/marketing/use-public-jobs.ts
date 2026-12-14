"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { formatPay, type MarketingJob } from "@/content/jobs";

const summarySchema = z.object({
  id: z.string().uuid(), title: z.string(), employer_name: z.string(),
  employer_type: z.string().nullable(), industry: z.string().nullable(),
  location: z.string().nullable(), work_mode: z.string().nullable(),
  experience_min_months: z.number().nullable(), job_type: z.string().nullable(),
  employment_type: z.string().nullable(), salary_period: z.string().nullable(),
  salary_min_minor: z.number().nullable(), salary_max_minor: z.number().nullable(),
  skills: z.array(z.string()), published_at: z.string().datetime({ offset: true }),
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
    skills: job.skills, publishedAt: job.published_at, isLive: true,
    postedDaysAgo: Math.max(0, Math.floor((Date.now() - new Date(job.published_at).getTime()) / 86400000)),
  };
}

export function usePublicJobs() {
  const [jobs, setJobs] = useState<MarketingJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      setJobs([]);
      try {
        const items: MarketingJob[] = [];
        const seen = new Set<string>();
        let cursor: string | null = null;
        do {
          const response = await fetch(`/api/public/jobs${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, { signal: controller.signal, cache: "no-store" });
          if (!response.ok) throw new Error("Jobs are temporarily unavailable. Please try again.");
          const page = pageSchema.parse(await response.json());
          items.push(...page.items.map(listing));
          cursor = page.next_cursor;
          if (cursor && seen.has(cursor)) throw new Error("Unable to load jobs. Please try again.");
          if (cursor) seen.add(cursor);
        } while (cursor);
        setJobs(Array.from(new Map(items.map(job => [job.id, job])).values()));
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error && !(cause instanceof z.ZodError) ? cause.message : "Unable to load jobs. Please try again.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);
  return { jobs, loading, error, retry: () => setAttempt(value => value + 1) };
}
