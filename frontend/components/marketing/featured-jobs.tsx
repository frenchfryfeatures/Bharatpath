"use client";
import Link from "@/components/marketing/marketing-link";
import { ArrowRight } from "lucide-react";
import { JobCard } from "@/components/marketing/fragments/job-row";
import { usePublicJobs } from "@/components/marketing/use-public-jobs";
import { AccentTitle } from "@/components/marketing/accent-title";
import { buttonClass } from "@/components/marketing/ui";

export function FeaturedJobs() {
  const { jobs, loading, error, retry } = usePublicJobs();
  return (
    <section aria-labelledby="featured-heading" className="bp-jobs-surface py-16 sm:py-20">
      <div className="shell">
        <div className="bp-jobs-heading">
          <div>
            <h2 id="featured-heading" className="bp-h2"><AccentTitle text="Roles open *right now*" underline /></h2>
            <p>Explore opportunities from employers hiring across India.</p>
          </div>
          <Link href="/jobs/" className="bp-jobs-browse">Browse every role <ArrowRight className="h-5 w-5" aria-hidden="true" /></Link>
        </div>
        {loading && <p role="status" className="rounded-2xl bg-white p-8 text-muted">Loading the latest jobs…</p>}
        {error && <div role="alert" className="rounded-2xl bg-white p-8"><p>{error}</p><button type="button" onClick={retry} className={`${buttonClass("primary")} mt-4`}>Try again</button></div>}
        {!loading && !error && jobs.length === 0 && <p className="rounded-2xl bg-white p-8 text-muted">New opportunities are on their way. Check back soon.</p>}
        <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3 xl:gap-6">
          {jobs.slice(0, 6).map((j) => (
            <li key={j.id}>
              <JobCard job={j} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

