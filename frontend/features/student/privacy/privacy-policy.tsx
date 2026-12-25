"use client";


import Link from "next/link";

import { StudentPage } from "@/features/student/shell";
import { CONTACT_EMAIL } from "@/lib/site";

import { DataRights } from "./data-rights";
import { OffersSwitch } from "./offers-switch";
import { OFFERS_CLAUSE, PRIVACY_POLICY_SECTIONS, PRIVACY_POLICY_UPDATED } from "./policy-content";
import { BackLink } from "@/components/common/back-link";

const LINK =
  "w-fit text-[14px] font-semibold text-[#5F4DB2] underline underline-offset-2 hover:text-[#4A3E8F]";

/**
 * Profile → Privacy Policy (2026-12-15): the policy the app shows, then "Your
 * data" (request an export or deletion, as the app does under its policy).
 * Until now a signed-in student could only reach the public /privacy page,
 * which sits outside the portal and says something shorter.
 */
export function PrivacyPolicy() {
  return (
    <StudentPage>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <BackLink href="/student/profile" tone="student">Back to profile</BackLink>
        <div>
          <h1 className="text-[24px] font-semibold leading-[30px] tracking-[-0.3px] text-[#0A1931]">
            Privacy Policy
          </h1>
          <p className="mt-2 text-[14px] leading-[21px] text-[#5F6B80]">
            Last updated: {PRIVACY_POLICY_UPDATED}
          </p>
        </div>

        <div className="flex flex-col gap-5 rounded-[20px] border border-[#E7E0D4] bg-white p-5 sm:p-6">
          {PRIVACY_POLICY_SECTIONS.map((section) => (
            <section key={section.title} className="flex flex-col gap-1.5">
              <h2 className="text-[16px] font-semibold leading-6 text-[#0A1931]">{section.title}</h2>
              <p className="text-[14px] leading-6 text-[#3A4761]">{section.text}</p>
            </section>
          ))}
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <a href={`mailto:${CONTACT_EMAIL}?subject=Privacy`} className={LINK}>
              Contact us about privacy
            </a>
            <Link href="/terms" target="_blank" className={LINK}>
              Read the Terms of use
            </Link>
          </div>
        </div>

        <section className="flex flex-col gap-3 rounded-[20px] border border-[#E7E0D4] bg-white p-5 sm:p-6">
          <h2 className="text-[16px] font-semibold leading-6 text-[#0A1931]">{OFFERS_CLAUSE.title}</h2>
          <p className="text-[14px] leading-6 text-[#3A4761]">{OFFERS_CLAUSE.text}</p>
          <OffersSwitch />
        </section>

        <section id="your-data" aria-label="Your data" className="scroll-mt-24">
          <DataRights />
        </section>
      </div>
    </StudentPage>
  );
}
