import Link from "@/components/marketing/marketing-link";
import { ArrowRight, Briefcase, Clock, IndianRupee, MapPin } from "lucide-react";

import { Chip } from "@/components/marketing/ui";
import { formatPay, postedLabel, type MarketingJob } from "@/content/jobs";

/** Organisation initials, in a tinted square: example roles name no employer, so no logo. */
export function OrgMark({ job, size = 44 }: { job: MarketingJob; size?: number }) {
  const tones = ["bg-lavender text-purple-deep", "bg-gold-soft text-gold-ink", "bg-green-soft text-green", "bg-lilac text-purple-night"];
  const tone = tones[job.id.length % tones.length];
  const initials = job.organisation
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
  return (
    <span className={`grid shrink-0 place-items-center rounded-xl text-[14px] font-bold ${tone}`} style={{ width: size, height: size }} aria-hidden="true">
      {initials}
    </span>
  );
}

/** Compact row for the hero search. */
export function JobRow({ job }: { job: MarketingJob }) {
  return (
    <div className="flex items-center gap-3">
      <OrgMark job={job} size={40} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-ink">{job.title}</p>
        <p className="truncate text-[13px] text-muted">
          {job.mode === "Remote" ? "Remote" : job.city} · {job.experience}
        </p>
      </div>
      <Chip tone="lavender">{job.type}</Chip>
    </div>
  );
}

/** The listing card used on the board and in featured grids. */
export function JobCard({ job, href }: { job: MarketingJob; href?: string }) {
  const title = job.title.toLowerCase();
  const dateLabel = !job.isLive
    ? "Example listing"
    : job.external && !job.publishedAt
      ? job.postedLabelOverride ?? "Date not listed"
      : postedLabel(job.postedDaysAgo);
  const accent = ["Manufacturing", "Food processing"].includes(job.industry) ? "gold"
    : job.id.includes("nurse") || job.industry === "Logistics" || /support|quality|qa/.test(title) ? "blue"
    : /cloud|operations|architect/.test(title) ? "gold"
    : ["Technology", "Healthcare", "Energy"].includes(job.industry) || /developer|engineer/.test(title) ? "green" : "purple";
  return (
    <article className="bp-job-card group" data-accent={accent}>
      <div className="bp-job-card-heading">
        <OrgMark job={job} size={54} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[18px] font-bold leading-snug tracking-[-0.025em] text-ink">
            <Link href={href ?? (job.external ? `/jobs/external/${job.id}/` : job.isLive ? `/student/jobs/${job.id}/` : `/jobs/${job.id}/`)} className="bp-job-card-link">{job.title}</Link>
          </h3>
          <p className="mt-1 text-[14px] text-muted">{job.organisation}</p>
        </div>
      </div>
      <ul className="bp-job-card-details">
        <li><MapPin aria-hidden="true" />{job.mode === "Remote" ? "Remote" : [job.city, job.state].filter(Boolean).join(", ")}</li>
        <li><Briefcase aria-hidden="true" />{job.experience}</li>
        <li className="w-full tabular"><IndianRupee aria-hidden="true" />{(job.salaryLabel ?? formatPay(job.payFrom, job.payTo)).replace("₹", "")}</li>
      </ul>
      <div className="bp-job-card-tags">
        {job.type && <span className="bp-job-tag bp-job-tag-purple">{job.type}</span>}
        {job.mode && job.mode !== "On-site" && <span className="bp-job-tag bp-job-tag-green">{job.mode}</span>}
        {job.external && <span className="bp-job-tag bp-job-tag-blue">Company site</span>}
        {job.aiInterview && <span className="bp-job-tag bp-job-tag-blue">AI Interview</span>}
        {job.orgSize && <span className={`bp-job-tag ${job.orgSize === "MSME" ? "bp-job-tag-gold" : "bp-job-tag-blue"}`}>{job.orgSize}</span>}
      </div>
      <div className="bp-job-card-footer">
        <span className="inline-flex items-center gap-2 text-[12px] text-ink sm:text-[13px]">
          <Clock className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />{dateLabel}
        </span>
        {/* BP-25: an example row cannot take an application, so it never says Apply. */}
        <span className="bp-job-apply">{job.isLive ? "Apply" : "Preview"} <ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
      </div>
    </article>
  );
}
