import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";

import { GovBulletin } from "@/components/marketing/gov-bulletin";
import type { GovSource } from "@/content/gov";
import { loadGovBulletin } from "@/content/load-gov-bulletin";

export const metadata: Metadata = {
  title: "Government jobs bulletin",
  description: "Recruitment notices from official government websites in one list, each linked to its official source.",
  alternates: { canonical: "/government-jobs/" },
};

export default async function GovernmentJobsPage() {
  const bulletin = await loadGovBulletin();
  const updated = bulletin?.fetchedAt
    ? new Date(bulletin.fetchedAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
    : null;
  const publishing = bulletin?.sources.filter((source) => source.count > 0).length ?? 0;
  const byState = new Map<string, GovSource[]>();
  for (const source of bulletin?.sources ?? []) {
    const group = byState.get(source.state) ?? [];
    group.push(source);
    byState.set(source.state, group);
  }
  const sections = [...byState.entries()].sort(([a], [b]) => a.localeCompare(b));
  return (
    <div className="shell pb-10 pt-8 sm:pt-12">
      <div className="grid gap-8 lg:grid-cols-[1fr_380px] lg:items-end">
        <div>
          <h1 className="text-[clamp(36px,4.6vw,64px)] font-semibold leading-[1.02] tracking-[-0.045em]">
            Government jobs <span className="text-purple">bulletin</span>
          </h1>
          <p className="mt-4 max-w-[60ch] text-[17px] text-body">
            Recruitment notices from official government websites, gathered in one list so you do not have to check a dozen sites every morning. Every notice opens on its official source.
          </p>
          {updated && <p className="mt-3 text-[15px] text-muted">Updated {updated} IST · Notices from {publishing} sources</p>}
        </div>
        <aside className="flex items-start gap-3 rounded-[24px] border border-[#efe0b0] bg-gold-soft p-5 text-[15px] text-body">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-gold-ink" aria-hidden="true" />
          <p>
            BharatPath does not run these recruitments. Read the official notification for eligibility and dates, apply only on the official website, and never pay anyone who promises a government job.
          </p>
        </aside>
      </div>

      <div className="mt-10">
        {bulletin ? <GovBulletin data={bulletin} renderedAt={new Date().toISOString()} />
          : <p className="rounded-[20px] border border-line bg-paper p-6 text-muted">The recruitment bulletin is temporarily unavailable. Please try again shortly.</p>}
      </div>

      {sections.length > 0 && (
        <section aria-labelledby="sources" className="mt-14">
          <h2 id="sources" className="text-[22px] font-semibold tracking-[-0.02em]">
            Official recruitment websites
          </h2>
          <p className="mt-2 text-[15px] text-muted">Find recruitment portals by state and union territory, including sources without notices in this update.</p>
          <div className="mt-4 grid items-start gap-3 md:grid-cols-2">
            {sections.map(([state, sources]) => (
              <details key={state} className="rounded-[20px] border border-line bg-paper px-5">
                <summary className="min-h-14 cursor-pointer py-4 font-semibold text-ink">{state === "All India" ? "National and sector sources" : state}</summary>
                <ul className="mb-4 space-y-2">
                  {sources.map((source) => (
                    <li key={source.id} className="flex flex-wrap items-baseline gap-x-2">
                      {source.homepage ? (
                        <a href={source.homepage} target="_blank" rel="noopener noreferrer nofollow" className="text-[15px] font-medium text-purple hover:underline">{source.name}</a>
                      ) : source.name}
                      {source.count > 0 && <span className="text-sm text-muted">{source.count} {source.count === 1 ? "notice" : "notices"}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
