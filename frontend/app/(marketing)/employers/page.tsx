import type { Metadata } from "next";
import { Check, X } from "lucide-react";

import { CtaOpen } from "@/components/marketing/cta-open";
import { FaqList } from "@/components/marketing/faq-list";
import {
  PipelineFragment,
  PostJobFragment,
  ShortlistInviteFragment,
  TeamFragment,
} from "@/components/marketing/fragments/misc";
import { PageHero } from "@/components/marketing/page-hero";
import { PHOTO_PLACEMENTS } from "@/components/marketing/photography";
import { AudienceIntro } from "@/components/marketing/audience-intro";
import { SplitRow, SplitRows } from "@/components/marketing/split-rows";
import { SectionHeading } from "@/components/marketing/ui";
import { EMPLOYER_FAQ } from "@/content/faq";

export const metadata: Metadata = {
  title: "Hire on BharatPath",
  description:
    "Post roles, search confirmed candidates by skill, city and readiness band, and move applicants to hired. Built for MSMEs, startups and large employers across India.",
  alternates: { canonical: "/employers/" },
};

const COMPARISONS = [
  {
    topic: "Candidate CVs",
    oldWay: "Unchecked PDFs, often padded with hidden keywords.",
    newWay: "Every candidate confirms their CV, and hidden-text tricks are flagged.",
  },
  {
    topic: "Shortlisting",
    oldWay: "Read 200 CVs to find the 5 who fit.",
    newWay: "Filter by skill, city, experience and readiness band in seconds.",
  },
  {
    topic: "Pricing",
    oldWay: "Pay per CV unlocked, with surprise top-ups.",
    newWay: "One simple plan for your whole team.",
  },
  {
    topic: "Tracking hires",
    oldWay: "Applicants lost in spreadsheets.",
    newWay: "One live board, from first message to confirmed hire.",
  },
];

const ONBOARDING_STEPS = [
  {
    step: "Step 1",
    title: "Create your business workspace",
    body: "Sign up with your work email, set up your organisation's public profile and invite your recruiters or viewers - free before you pay.",
  },
  {
    step: "Step 2",
    title: "Complete business verification & plan",
    body: "Submit your statutory business details (KYB) and activate your subscription period to unlock job publishing and candidate search.",
  },
  {
    step: "Step 3",
    title: "Post roles or search & invite",
    body: "Publish roles with custom screening questions, or search the candidate pool by skill and readiness band and send direct Shortlist Invitations.",
  },
  {
    step: "Step 4",
    title: "Message, interview and confirm hire",
    body: "Move candidates from Viewed to Shortlisted, Interview and Decision. Message them directly on the board and record mutually confirmed hires.",
  },
];

export default function EmployersPage() {
  return (
    <>
      <PageHero
        lines={["Build the team", "for what's next."]}
        lead="From technology companies and established manufacturers to healthcare groups and national retail networks, find skilled professionals and emerging talent across India. Hire by skill, experience and readiness, with every application in one workspace."
        primary={{ href: "/signup/employer/", label: "Create business account" }}
        secondary={{ href: "/login?as=employer", label: "Employer sign in" }}
        photography="employers"
        stage="purple"
      />

      {/* Who hires on BharatPath */}
      <AudienceIntro
        id="who-hires"
        photo={PHOTO_PLACEMENTS.employers.intro}
        title="Built for *Bharat's businesses*"
        paragraphs={[
          "Every business hires differently. Whether you run a small workshop, a growing startup or a company with branches across states, BharatPath helps you find people with the skills you need and bring them on board with confidence.",
          "Post roles in minutes, search candidates by skill, city and experience, and follow every applicant from first look to confirmed hire, all in one place, whatever your sector or size.",
        ]}
        tagline="Every industry. Every size. The right people for your team."
      />

      {/* Old Way vs BharatPath Way Comparison */}
      <section aria-labelledby="why-switch" className="shell py-16 sm:py-24">
        <SectionHeading
          id="why-switch"
          title="Why hiring teams *switch*"
          lead="Stop paying per resume just to sort through unverified PDFs. BharatPath gives you structured signal before you open a single profile."
        />
        <div className="overflow-hidden rounded-[24px] border border-line bg-paper shadow-card">
          <div className="hidden grid-cols-[0.75fr_1fr_1fr] md:grid" aria-hidden="true">
            <span />
            <span className="px-6 py-4 text-[14px] font-semibold uppercase tracking-[0.08em] text-muted">Traditional job boards</span>
            <span className="bg-lavender px-6 py-4 text-[14px] font-semibold uppercase tracking-[0.08em] text-purple">With BharatPath</span>
          </div>
          <dl>
            {COMPARISONS.map((c) => (
              <div key={c.topic} className="grid border-t border-line first:border-t-0 md:grid-cols-[0.75fr_1fr_1fr] md:first:border-t">
                <dt className="px-5 pt-5 text-[18px] font-semibold tracking-[-0.015em] text-ink sm:px-6 md:py-6">{c.topic}</dt>
                <dd className="flex items-start gap-3 px-5 py-3 text-[16px] leading-relaxed text-muted sm:px-6 md:py-6">
                  <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-sand text-muted"><X className="h-3 w-3" strokeWidth={3} aria-hidden="true" /></span>
                  <span><span className="sr-only">Traditional job boards: </span>{c.oldWay}</span>
                </dd>
                <dd className="flex items-start gap-3 bg-lavender px-5 py-4 text-[16px] font-medium leading-relaxed text-ink sm:px-6 md:py-6">
                  <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-purple text-white"><Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" /></span>
                  <span><span className="sr-only">With BharatPath: </span>{c.newWay}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Capabilities SplitRows - zero duplicate fragments */}
      <SplitRows
        id="employer-how"
        eyebrow="Hiring Workspace"
        heading="How hiring works on *BharatPath*"
        lead="From your first role post to a mutually confirmed hire, every step happens inside one structured workspace."
      >
        <SplitRow
          step="01"
          eyebrow="Structured Job Composer"
          title="Post a role in minutes"
          body="Set the city, pay and readiness band, and add screening questions that sort applicants for you."
          points={["Screening questions", "Band threshold", "Public or unlisted"]}
          fragment={<PostJobFragment />}
          stage="lavender"
        />
        <SplitRow
          step="02"
          eyebrow="Masked Discovery & Direct Shortlist"
          title="Find the right candidates and invite them"
          body="Search by skill, city and readiness band, then open a profile for full contact and CV."
          points={["Skill search", "Full profile", "Shortlist invites"]}
          fragment={<ShortlistInviteFragment />}
          stage="purple"
          flip
        />
        <SplitRow
          step="03"
          eyebrow="Live Hiring Pipeline"
          title="Every applicant on one live board"
          body="Move candidates from viewed to hired, and message or send interview links from the card."
          points={["Live board", "Messaging", "Confirmed hires"]}
          fragment={<PipelineFragment />}
          stage="gold"
        />
        <SplitRow
          step="04"
          eyebrow="Role-Based Team Access"
          title="Hire together as a team"
          body="Invite recruiters and viewers by work email, while the owner stays in charge."
          points={["Team roles", "Instant revoke", "Audit trail"]}
          fragment={<TeamFragment />}
          stage="lavender"
          flip
        />
      </SplitRows>

      {/* 4-Step Employer Onboarding Flow */}
      <section aria-labelledby="employer-steps" className="bg-sand py-16 sm:py-24">
        <div className="shell">
          <SectionHeading
            id="employer-steps"
            title="First shortlist *in four steps*"
            lead="Set up your organisation and team for free. Activate your plan when you are ready to publish roles and open candidate profiles."
          />
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ONBOARDING_STEPS.map((s) => (
              <li key={s.step} data-reveal className="flex flex-col justify-between rounded-[24px] border border-line bg-paper p-6 shadow-card">
                <div>
                  <span className="inline-flex rounded-full bg-lavender px-3 py-1 text-[13px] font-semibold text-purple-deep">
                    {s.step}
                  </span>
                  <h3 className="mt-4 text-[20px] font-semibold leading-snug tracking-[-0.02em]">{s.title}</h3>
                  <p className="mt-2.5 text-[15px] leading-relaxed text-muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <FaqList items={EMPLOYER_FAQ} group="employer-faq" />
      <CtaOpen title="Make your next hire" defaultAudience="employer" />
    </>
  );
}
