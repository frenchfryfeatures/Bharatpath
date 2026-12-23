import type { Candidate, CandidateBadge, CandidateBand } from "./types";

export type SearchSort = "match" | "experience_desc" | "experience_asc";

export interface SearchFilters {
  skills: string[];
  cities: string[];
  state: string | null;
  job_title: string | null;
  min_months: number | null;
  max_months: number | null;
  min_salary_inr: number | null;
  max_salary_inr: number | null;
  product_company: boolean;
  bands: CandidateBand[];
  badges: CandidateBadge[];
  sort: SearchSort;
  top: number | null;
}

export interface SearchRecord {
  id: string;
  saved: boolean;
  created_at: string;
  filters: SearchFilters;
}

function duration(months: number) {
  const years = Math.floor(months / 12);
  const extra = months % 12;
  return [years && `${years} yr`, (extra || !years) && `${extra} mo`].filter(Boolean).join(" ");
}

function pay(rupees: number) {
  return rupees % 1000 === 0 ? `${rupees / 100000} LPA` : `₹${rupees.toLocaleString("en-IN")}/yr`;
}

// Show only the request's pay bounds. A match never discloses a person's salary.
export function searchLabels(filters: SearchFilters, candidate?: Candidate): string[] {
  const f = filters;
  const labels = [...f.skills];
  if (f.job_title) labels.push(`${f.job_title} role`);
  if (f.cities.length || f.state) {
    labels.push(candidate?.location ?? [f.cities.join(" or "), f.state].filter(Boolean).join(", "));
  }
  if (candidate && (f.min_months !== null || f.max_months !== null)) {
    const years = candidate.experienceYears;
    labels.push(
      years
        ? `${years} full ${years === 1 ? "year" : "years"} of experience`
        : "Under 1 year of experience",
    );
  } else {
    if (f.min_months !== null) labels.push(`At least ${duration(f.min_months)}`);
    if (f.max_months !== null) labels.push(`Up to ${duration(f.max_months)}`);
  }
  if (f.min_salary_inr) labels.push(`Expected pay ≥ ${pay(f.min_salary_inr)}`);
  if (f.max_salary_inr) {
    const max = f.max_salary_inr;
    labels.push(
      (max + 1) % 1000 === 0 ? `Expected pay below ${pay(max + 1)}` : `Expected pay ≤ ${pay(max)}`,
    );
  }
  if (f.product_company) labels.push("Product company mentioned in work history");
  if (f.bands.length || candidate) {
    labels.push(`${(candidate?.band ?? f.bands.join(" or ")).toLowerCase()} band`);
  }
  for (const badge of f.badges) {
    labels.push(badge === "COURSE_COMPLETED" ? "Course completed" : "Mock interview completed");
  }
  if (!candidate && f.top) labels.push(`Top ${f.top}`);
  return labels.length ? labels : ["All visible candidates"];
}
