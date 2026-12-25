import type { Metadata } from "next";
import { Award } from "lucide-react";

import { CtaOpen } from "@/components/marketing/cta-open";
import { FaqList } from "@/components/marketing/faq-list";
import { ApplicationTracker } from "@/components/marketing/fragments/application-tracker";
import {
  ConsentFragment,
  ReferralFragment,
  StudentSeatDetailFragment,
} from "@/components/marketing/fragments/misc";
import { AudienceIntro } from "@/components/marketing/audience-intro";
import { PageHero } from "@/components/marketing/page-hero";
import { PHOTO_PLACEMENTS } from "@/components/marketing/photography";
import { SplitRow, SplitRows } from "@/components/marketing/split-rows";
import { AccentTitle } from "@/components/marketing/accent-title";
import { SectionHeading } from "@/components/marketing/ui";
import { COLLEGE_FAQ } from "@/content/faq";

export const metadata: Metadata = {
  title: "For colleges and institutions",
  description:
    "Bring your students onto BharatPath with a referral code or roster, give them full platform access through your seats, and follow placement outcomes across your cohort.",
  alternates: { canonical: "/colleges/" },
};

const SEAT_BENEFITS = [
  {
    title: "Zero subscription cost for the student",
    body: "A linked student assigned to one of your active college seats gets full candidate platform access without paying for an individual subscription.",
  },
  {
    title: "Standardized, clean batch CVs",
    body: "Every student builds or uploads a CV and reviews extracted skills and education through our Confirm Gate - eliminating messy formatting before employers look.",
  },
  {
    title: "A readiness profile & band for each student",
    body: "Students receive their three-digit readiness profile and employer-facing band (Entry, Developing, Solid, Strong) so employers can shortlist by capability.",
  },
  {
    title: "Direct access to pan-India employers",
    body: "Your batch is no longer limited to the handful of companies that visit campus in person. Students apply to verified MSMEs and enterprises nationwide.",
  },
];

export default function CollegesPage() {
  return (
    <>
      <PageHero
        lines={["Placements that", "never close."]}
        lead="Engineering, arts, commerce, polytechnic, ITI or nursing: give every student a place to build their CV, prove their readiness and find work - while your placement cell tracks the entire batch through the season."
        primary={{ href: "/signup/college/", label: "Register your college" }}
        secondary={{ href: "/login?as=college", label: "College sign in" }}
        photography="colleges"
        stage="gold"
      />

      {/* Who it serves */}
      <AudienceIntro
        id="campus-types"
        photo={PHOTO_PLACEMENTS.colleges.intro}
        title="Built for *every campus*"
        paragraphs={[
          "Every institution prepares its students differently. Whatever your courses, location or size, BharatPath gives your placement cell modern tools to connect students with employers who are hiring now.",
          "Invite your batch with one code, cover their access with seats and follow their progress from linked to hired. Students choose what they share, so trust is built in from day one.",
        ]}
        tagline="Every campus. Every course. A path to work for every student."
      />

      {/* What a Sponsored Seat Unlocks */}
      <section aria-labelledby="seat-value" className="shell py-16 sm:py-24">
        <div className="rounded-[28px] border border-[#efe0b0] bg-gold-soft p-6 sm:p-10 lg:p-14">
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end lg:gap-16">
            <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-paper px-3.5 py-1 text-[13px] font-semibold text-gold-ink">
              <Award className="h-4 w-4" aria-hidden="true" /> College Seat Model
            </span>
            <h2 id="seat-value" className="bp-h2 mt-4">
              <AccentTitle text="What one *seat unlocks*" />
            </h2>
            </div>
            <p className="max-w-[58ch] text-[16px] text-body sm:text-[17px]">
              Instead of unpredictable tiers, your institution holds a fixed seat allowance for the period. Every seated student gets immediate access to the full candidate job-search experience.
            </p>
          </div>
          <dl className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SEAT_BENEFITS.map((b) => (
              <div key={b.title} className="rounded-[20px] bg-paper p-5 shadow-card">
                <dt className="text-[17px] font-bold leading-snug tracking-[-0.015em] text-ink">{b.title}</dt>
                <dd className="mt-2.5 text-[14px] leading-relaxed text-muted">{b.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Capabilities SplitRows - zero duplicate fragments */}
      <SplitRows
        id="college-how"
        eyebrow="Campus Placement Workflow"
        heading="How placement teams *work here*"
        lead="Simple student onboarding, automatic seat assignment and live placement telemetry - all in one placement desk."
      >
        <SplitRow
          step="01"
          eyebrow="Batch Onboarding"
          title="Bring your whole batch on board"
          body="Share one referral code or upload a roster, and students link in seconds."
          points={["One referral code", "Roster upload", "Rotate codes"]}
          fragment={<ReferralFragment />}
          stage="lavender"
        />
        <SplitRow
          step="02"
          eyebrow="Sponsored Seat Access"
          title="Your seats cover their subscription"
          body="A student who links is covered by a college seat automatically, at no cost to them."
          points={["Automatic seats", "Free for students", "Reusable seats"]}
          fragment={<ApplicationTracker reached={2} title="Accounts assistant" org="Textile exporter · Ludhiana" />}
          stage="purple"
          flip
        />
        <SplitRow
          step="03"
          eyebrow="Two-Stage DPDP Consent"
          title="Students decide what you see"
          body="Linked students count in batch analytics, and you see names only when they choose to share."
          points={["Batch analytics", "Opt-in named view", "Change anytime"]}
          fragment={<ConsentFragment />}
          stage="gold"
        />
        <SplitRow
          step="04"
          eyebrow="Individual & Cohort Telemetry"
          title="Follow students from application to offer"
          body="For students who share, see their CV, readiness band, preparation and hires in one place."
          points={["Confirmed CVs", "Interview progress", "Confirmed hires"]}
          fragment={<StudentSeatDetailFragment />}
          stage="lavender"
          flip
        />
      </SplitRows>

      <FaqList items={COLLEGE_FAQ} group="college-faq" />
      <CtaOpen title="Bring your batch on board" defaultAudience="college" />
    </>
  );
}
