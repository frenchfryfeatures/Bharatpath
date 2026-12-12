import type { Metadata } from "next";
import { Check } from "lucide-react";

import { AppDownload } from "@/components/marketing/app-download";
import { CtaOpen } from "@/components/marketing/cta-open";
import { FaqList } from "@/components/marketing/faq-list";
import {
  AssistantFragment,
  InterviewFragment,
  ReadinessProfileFragment,
  StreakFragment,
} from "@/components/marketing/fragments/misc";
import { ResumeReview, ResumeUpload } from "@/components/marketing/fragments/resume-review";
import { PageHero } from "@/components/marketing/page-hero";
import { Photo, PHOTO_PLACEMENTS } from "@/components/marketing/photography";
import { SplitRow, SplitRows } from "@/components/marketing/split-rows";
import { ViewedByDemo } from "@/components/marketing/trust-demos";
import { AccentTitle } from "@/components/marketing/accent-title";
import { SectionHeading } from "@/components/marketing/ui";
import { STUDENT_FAQ } from "@/content/faq";

export const metadata: Metadata = {
  title: "For students and job seekers",
  description:
    "Build or upload your CV, check what we read, strengthen your readiness profile, apply to roles across India and follow every application. In your language.",
  alternates: { canonical: "/students/" },
};

const READINESS_CRUX = [
  {
    title: "You approve your CV before any Bharatpath Score exists",
    body: "You see every detail from your CV before it counts, and you confirm it in your own words. Your score always starts from a profile you have checked and approved.",
  },
  {
    title: "Employers see your band and your Bharatpath Score",
    body: "Search cards show your readiness band (Entry, Developing, Solid or Strong) with your confirmed skills and city. When an employer opens your full profile, they also see your exact Bharatpath Score.",
  },
  {
    title: "Grow with every step you take",
    body: "BharatPath helps you build skills, confidence and habits that last. As you grow, your Bharatpath Score grows with you, and so do your chances of landing the right job.",
  },
  {
    title: "Seen for your skills and experience",
    body: "Your profile puts what you can do first: your skills, experience and readiness. That is exactly what employers come here to find.",
  },
];

const FREE_ITEMS = [
  "Create your candidate account in 9 Indian languages",
  "Upload an existing PDF or Word CV (including scanned CVs)",
  "Build a clean CV from 13 professional templates & download as PDF",
  "Review and edit every extracted detail before confirmation",
  "Link to your college via referral code or invitation",
  "Track or withdraw your existing job applications anytime",
  "Browse the official Government Jobs Bulletin",
];

const UNLOCKED_ITEMS = [
  "Generate and refresh your Readiness Profile & Band",
  "Apply in one tap to verified roles across India",
  "Use the conversational AI Job-Search Assistant",
  "See which employers opened your profile in the last 90 days",
  "Receive direct Shortlist Invitations from hiring teams",
  "Access the career-readiness course and voice mock interviews (add-ons)",
];

export default function StudentsPage() {
  return (
    <>
      <PageHero
        lines={["Your first job,", "or your next."]}
        lead="Freshers, ITI and diploma holders, graduates and people changing careers: put a verified CV in front of employers hiring near you, strengthen your readiness profile, and see every stage of every application."
        primary={{ href: "/signup/student/", label: "Create free account" }}
        secondary={{ href: "/jobs/", label: "Browse jobs" }}
        photography="students"
        stage="purple"
      />

      {/* Who thrives on BharatPath */}
      <section aria-labelledby="who-students" className="shell pt-12 sm:pt-20">
        <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
          <div className="relative aspect-[4/3] overflow-hidden rounded-[28px]">
            <Photo name={PHOTO_PLACEMENTS.students.paths} />
          </div>
          <div className="max-w-[600px]">
            <h2 id="who-students" className="bp-h2">
              <AccentTitle text="Built for every *path into work*" />
            </h2>
            <p className="mt-5 text-[16px] leading-relaxed text-muted sm:text-[18px]">
              Your career path is your own. Whatever your background, qualification or field, BharatPath helps you showcase what you can do and take your next step with confidence.
            </p>
            <p className="mt-4 text-[16px] leading-relaxed text-muted sm:text-[18px]">
              Whether you are starting out, returning to work, exploring a new direction or growing in your career, put your skills and experience front and centre. Build your CV, prepare for interviews and discover opportunities across roles and industries, all in one place.
            </p>
            <p className="mt-6 text-[17px] font-semibold text-purple-deep">
              Many backgrounds. Many ambitions. A path forward for you.
            </p>
          </div>
        </div>
      </section>

      {/* Dedicated Section: Understand Your Readiness Profile */}
      <section aria-labelledby="readiness-heading" className="shell py-12 sm:py-16">
        <div className="rounded-[28px] border border-lilac-line bg-lavender p-5 sm:p-8 lg:p-9">
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end lg:gap-16">
              <div>
                <span className="inline-flex items-center rounded-full bg-paper px-3.5 py-1 text-[13px] font-semibold text-purple-deep">
                  Candidate Readiness Profile
                </span>
                <h2
                  id="readiness-heading"
                  className="bp-h2 mt-3"
                >
                  <AccentTitle text="Understand your *Readiness Profile*" />
                </h2>
              </div>
              <p className="max-w-[58ch] text-[16px] leading-relaxed text-body">
                Turn your confirmed skills, experience and preparation into a clear readiness profile. Employers see your readiness band and Bharatpath Score, so the right roles can find you.
              </p>
            </div>
          <div className="mt-6 grid gap-5 lg:grid-cols-[1.35fr_1fr] lg:items-stretch lg:gap-6">
              <dl className="grid gap-3 sm:grid-cols-2 lg:auto-rows-fr">
                {READINESS_CRUX.map((item) => (
                  <div key={item.title} className="rounded-[20px] bg-paper p-4 shadow-card">
                    <dt className="text-[15px] font-bold leading-snug tracking-[-0.015em] text-ink">{item.title}</dt>
                    <dd className="mt-2 text-[14px] leading-relaxed text-muted">{item.body}</dd>
                  </div>
                ))}
              </dl>
            <div className="flex justify-center lg:[&>div]:max-w-none lg:[&>div]:h-full">
              <ReadinessProfileFragment />
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities SplitRows */}
      <SplitRows
        id="students-how"
        eyebrow="Candidate Toolkit"
        heading="Everything you need to *get hired*"
        lead="Every tool is designed to work smoothly on your phone or browser in nine Indian languages - from building your first CV to confirming a job offer."
      >
        <SplitRow
          step="01"
          eyebrow="Resume Builder & Upload"
          title="A professional CV, even without experience"
          body="Upload the CV you have, or build one from our templates in minutes."
          points={["PDF & Word", "Phone scans read", "Free PDF download"]}
          fragment={<ResumeUpload />}
          stage="lavender"
        />
        <SplitRow
          step="02"
          eyebrow="The Confirm Gate"
          title="You approve every line before it counts"
          body="See everything we read from your CV, fix anything, then confirm it yourself."
          points={["Edit anything", "Unlimited drafts", "You confirm first"]}
          fragment={<ResumeReview />}
          stage="purple"
          flip
        />
        <SplitRow
          step="03"
          eyebrow="Voice Mock Interviews"
          title="Practise interviews out loud, in your language"
          body="Questions written for your CV, spoken aloud, with clear feedback on every answer."
          points={["Your language", "Built from your CV", "Answer feedback"]}
          fragment={<InterviewFragment />}
          stage="gold"
        />
        <SplitRow
          step="04"
          eyebrow="Job-Search Assistant"
          title="Find jobs by simply asking"
          body="Tell the assistant the role, city or pay you want, and it brings matching openings to you."
          points={["Just ask", "Skips applied jobs", "You confirm"]}
          fragment={<AssistantFragment />}
          stage="lavender"
          flip
        />
        <SplitRow
          step="05"
          eyebrow="Privacy & Profile Views"
          title="See which employers opened your profile"
          body="Your contact details stay hidden on search, and every profile open shows in your 90-day log."
          points={["Private contact", "90-day view log", "Shortlist invites"]}
          fragment={
            <div className="w-full max-w-[420px] rounded-[20px] border border-line bg-paper p-5 shadow-card">
              <p className="mb-3 text-[14px] font-semibold text-ink">Organisations that opened your profile</p>
              <ViewedByDemo />
              <p className="mt-3 text-[12px] text-muted">Showing activity from the last 90 days · Every open is audited</p>
            </div>
          }
          stage="purple"
        />
        <SplitRow
          step="06"
          eyebrow="Daily Streaks & Campus Link"
          title="Build daily habits and link your college"
          body="Check in each day to grow your streak, and link your college code for a sponsored seat."
          points={["Streak milestones", "College seats", "You control sharing"]}
          fragment={<StreakFragment />}
          stage="gold"
          flip
        />
      </SplitRows>

      {/* Free vs Plan / College Seat Clarity */}
      <section aria-labelledby="access-heading" className="bg-sand py-16 sm:py-24">
        <div className="shell">
          <SectionHeading
            id="access-heading"
            title="Start free, *unlock more later*"
            lead="Building your CV and checking how we read it costs nothing. When you are ready to score and apply, activate a candidate plan - or link a seat sponsored by your college."
          />
          <div className="grid gap-6 lg:grid-cols-2">
            <div data-reveal className="rounded-[24px] border border-line bg-paper p-6 shadow-card sm:p-8">
              <span className="inline-flex rounded-full bg-sand px-3 py-1 text-[13px] font-semibold text-body">
                Always free for everyone
              </span>
              <h3 className="mt-4 text-[24px] font-semibold tracking-[-0.025em]">Build, review and explore</h3>
              <ul className="mt-6 space-y-3.5">
                {FREE_ITEMS.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-[15px] text-body">
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-green-soft text-green">
                      <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div data-reveal className="rounded-[24px] border border-lilac-line bg-paper p-6 shadow-card sm:p-8">
              <span className="inline-flex rounded-full bg-lavender px-3 py-1 text-[13px] font-semibold text-purple-deep">
                Candidate plan or College seat
              </span>
              <h3 className="mt-4 text-[24px] font-semibold tracking-[-0.025em]">Get your Bharatpath Score and get discovered</h3>
              <ul className="mt-6 space-y-3.5">
                {UNLOCKED_ITEMS.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-[15px] text-body">
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-purple text-white">
                      <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <AppDownload photo={PHOTO_PLACEMENTS.students.app} />
      <FaqList items={STUDENT_FAQ} group="student-faq" />
      <CtaOpen title="Your path starts here" defaultAudience="student" />
    </>
  );
}
