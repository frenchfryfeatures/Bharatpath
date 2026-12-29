import Link from "next/link";
import { ArrowRight, FileText, UserRound, type LucideIcon } from "lucide-react";

import { MissingChips } from "@/features/student/components/missing-chips";
import { profileFieldHref } from "@/lib/career/profile-field-href";
import { countOf } from "@/lib/format/labels";
import type { OnboardingState } from "@/store/student/onboarding.api";

const NAMED = 3;
const card = "flex flex-col gap-3.5 rounded-[24px] border border-[#E7E0D4] bg-white p-5 sm:p-6";

/**
 * What a member has left to do. A bar and never a ring or a dial: it sits near
 * the score, and it is not part of it. The numbers are the server's.
 */
export function CompleteProfileCard({ state }: Readonly<{
  state: Pick<OnboardingState, "resume_state" | "profile_percent" | "missing_fields"> | undefined;
}>) {
  if (!state) return null;
  if (state.resume_state !== "SAVED") {
    const waiting = state.resume_state === "WAITING";
    return (
      <section aria-labelledby="complete-profile" className={`${card} sm:flex-row sm:items-center`}>
        <Heading icon={FileText} title={waiting ? "Your resume is waiting for you" : "Your resume is missing"}
          detail={waiting ? "Check what it says, and your Bharatpath Score starts from it." : "You need one to get your Bharatpath Score and apply for jobs."} />
        <Action href="/signup/student?step=resume" label={waiting ? "Check your resume" : "Add your resume"} />
      </section>
    );
  }
  const { missing_fields: missing, profile_percent: percent } = state;
  if (!missing.length || percent >= 100) return null;
  return (
    <section aria-labelledby="complete-profile" className={card}>
      <Heading icon={UserRound} title="Complete your profile" detail={`${countOf(missing.length, "detail")} left`} percent={percent} />
      <div role="progressbar" aria-label="Profile completed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-[#F0EBDF]">
        <div className="h-full rounded-full bg-[#5F4DB2]" style={{ width: `${percent}%` }} />
      </div>
      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
        <MissingChips fields={missing} most={NAMED} hrefFor={profileFieldHref} />
        <Action href={profileFieldHref(missing[0].key)} label="Finish profile" />
      </div>
      <p className="m-0 text-[12px] leading-4 text-[#5F6B80] max-sm:text-center">Not part of your Bharatpath Score.</p>
    </section>
  );
}

function Heading({ icon: Icon, title, detail, percent }: Readonly<{ icon: LucideIcon; title: string; detail: string; percent?: number }>) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#F1EAF7] text-[#5F4DB2]"><Icon size={20} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h2 id="complete-profile" className="m-0 text-[16px] font-semibold leading-[22px] text-[#0A1931]">{title}</h2>
        <p className="m-0 text-[13px] leading-[18px] text-[#5F6B80]">{detail}</p>
      </div>
      {percent !== undefined && <span className="shrink-0 text-[18px] font-semibold leading-6 text-[#5F4DB2]">{`${percent}%`}</span>}
    </div>
  );
}

function Action({ href, label }: Readonly<{ href: string; label: string }>) {
  return (
    <Link href={href} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[#5F4DB2] px-5 text-[15px] font-semibold text-white transition hover:bg-[#4A3E8F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] motion-reduce:transition-none">
      {label} <ArrowRight size={15} aria-hidden="true" />
    </Link>
  );
}
