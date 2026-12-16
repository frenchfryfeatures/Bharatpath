"use client";
import {ProfileInsightsCard} from "@/features/student/insights/page";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChangePasswordModal } from "@/components/auth/change-password-modal";
import { CareerOverview } from "./career-overview";
import { useAppSelector } from "@/store/hooks";
import {
  Bookmark,
  BookOpen,
  Building2,
  ChevronRight,
  CreditCard,
  Eye,
  FileText,
  Gift,
  LifeBuoy,
  SlidersHorizontal,
  KeyRound,
  GraduationCap,
  Mic2,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";

import {
  useGetCandidateSubscriptionQuery,
  useGetStudentApplicationCountQuery,
  useGetStudentCoursesQuery,
  useGetStudentProfileQuery,
  useGetStudentProfileViewsQuery,
  useGetStudentScoreQuery,
} from "@/store/student";
import { employerMonogram, formatDateTime } from "@/features/student/formatters";
import {
  interactiveCardClass,
  MonogramTile,
  StudentCard,
  StudentErrorState,
} from "@/features/student/components";
import { Skeleton } from "@/components/common/loading";
import { StudentProfileSkeleton } from "@/features/student/loading";
import { StudentPage } from "@/features/student/shell";

const profileReturnScrollKey = "student-profile-return-scroll";

export function StudentProfile() {
  const router = useRouter();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const accountEmail = useAppSelector((state) => state.auth.user?.email ?? "");
  const profile = useGetStudentProfileQuery();
  const score = useGetStudentScoreQuery();
  const applications = useGetStudentApplicationCountQuery("ACTIVE");
  const courses = useGetStudentCoursesQuery();
  // The plan badge on the Subscription card. Not part of `isLoading`: a failed
  // or still-loading read just leaves the card without a badge.
  const subscription = useGetCandidateSubscriptionQuery();
  const isLoading =
    profile.isLoading ||
    score.isLoading ||
    applications.isLoading ||
    courses.isLoading;
  const openReportsPage = (href: string) => {
    const scrollTop = document.querySelector<HTMLElement>("main.bp-scrollbar")?.scrollTop;
    if (scrollTop !== undefined) {
      sessionStorage.setItem(profileReturnScrollKey, String(scrollTop));
    }
    router.push(href);
  };

  useEffect(() => {
    if (isLoading) return;
    const sectionId = window.location.hash.slice(1);
    const savedScrollTop = sessionStorage.getItem(profileReturnScrollKey);
    const frame = requestAnimationFrame(() => {
      if (sectionId.startsWith("profile-")) {
        document.getElementById(sectionId)?.scrollIntoView({ block: "start" });
      } else if (savedScrollTop !== null) {
        document.querySelector<HTMLElement>("main.bp-scrollbar")?.scrollTo({ top: Number(savedScrollTop) });
      }
      sessionStorage.removeItem(profileReturnScrollKey);
    });
    return () => cancelAnimationFrame(frame);
  }, [isLoading]);

  if (isLoading) {
    return <StudentProfileSkeleton />;
  }

  return (
    <StudentPage>
      <div className="flex flex-col gap-6">
        <CareerOverview
          fullName={profile.data?.fullName ?? "Student"}
          email={accountEmail}
          summaryStats={
            <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-[1.5fr_1fr_1fr]">
              <StatTile
                value={
                  score.data?.status === "READY" && score.data.value != null
                    ? String(score.data.value)
                    : "-"
                }
                label="Bharatpath Score"
                tone="indigo"
                onClick={() => router.push("/student/score")}
              />
              <StatTile
                value={`${applications.data?.count ?? 0}${applications.data?.hasMore ? "+" : ""}`}
                label="Active applications"
                onClick={() => router.push("/student/board")}
              />
              <StatTile
                value={String(courses.data?.filter((course) => course.completed).length ?? 0)}
                label="Courses completed"
                onClick={() => router.push("/student/courses")}
              />
            </div>
          }
        >
          <div className="flex flex-col gap-4">
            <ProfileInsightsCard />
            <section
              id="profile-reports"
              className="scroll-mt-24 rounded-[20px] border border-[#E7E0D4] bg-white p-4"
            >
              <h2 className="text-[15px] font-semibold leading-5 text-[#0A1931]">
                Reports and learning
              </h2>
              <p className="mt-1 mb-4 text-[13px] leading-5 text-[#5F6B80]">
                Your resume review, assessments, interview feedback and courses
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <ProfileAction
                  icon={SlidersHorizontal}
                  title="Job preferences"
                  detail="Roles, locations, shifts, travel and salary"
                  tone="violet"
                  onClick={() => openReportsPage("/student/profile/preferences")}
                />
                <ProfileAction
                  icon={Gift}
                  title="Add-ons"
                  detail="Ways to earn rewards: courses, mock interviews, daily streak"
                  tone="gold"
                  onClick={() => openReportsPage("/student/profile/addons")}
                />
                <ProfileAction
                  icon={FileText}
                  title="Bharatpath Builder"
                  detail="Your resume, its versions and scoring history"
                  tone="violet"
                  onClick={() => openReportsPage("/student/profile/resume")}
                />
                <ProfileAction
                  icon={Mic2}
                  title="Interview report"
                  detail="Practice history and feedback"
                  tone="orange"
                  onClick={() =>
                    router.push("/student/interview#interview-history")
                  }
                />
                <ProfileAction
                  icon={BookOpen}
                  title="Skill courses"
                  detail={`${courses.data?.length ?? 0} available · ${courses.data?.filter((course) => course.completed).length ?? 0} completed`}
                  tone="blue"
                  onClick={() => openReportsPage("/student/courses")}
                />
                <ProfileAction
                  icon={GraduationCap}
                  title="College"
                  detail="Link a college, answer invitations, manage consent"
                  tone="blue"
                  onClick={() => openReportsPage("/student/college")}
                />
                <ProfileAction
                  icon={Bookmark}
                  title="Saved jobs"
                  detail="Jobs you bookmarked, kept for later"
                  tone="violet"
                  onClick={() => openReportsPage("/student/profile/saved-jobs")}
                />
                <ProfileAction
                  icon={CreditCard}
                  title="Subscription"
                  detail="Your plan, renewal and billing"
                  tone="green"
                  badge={
                    subscription.data?.state
                      ? {
                          text: subscription.data.state,
                          active: Boolean(subscription.data.has_access),
                        }
                      : undefined
                  }
                  onClick={() => openReportsPage("/student/subscription")}
                />
              </div>
            </section>

            <section
              id="profile-privacy"
              className="scroll-mt-24 flex flex-col gap-3 rounded-[20px] border border-[#E7E0D4] bg-white p-4"
            >
              <h2 className="text-[15px] font-semibold leading-5 text-[#0A1931]">
                Privacy and account
              </h2>
              <AccountRow
                icon={Eye}
                title="Profile views"
                detail="See which employers opened your profile"
                onClick={() => router.push("/student/privacy")}
              />
              <AccountRow
                icon={KeyRound}
                title="Change password"
                detail="Update the password you use to sign in"
                onClick={() => setPasswordOpen(true)}
              />
              <AccountRow
                icon={LifeBuoy}
                title="Contact support"
                detail="Write to the BharatPath team"
                onClick={() => router.push("/student/support")}
              />
              <AccountRow
                icon={ShieldCheck}
                title="Privacy policy"
                detail="How your information is used, and your data requests"
                onClick={() => router.push("/student/profile/privacy-policy")}
              />
            </section>
          </div>
        </CareerOverview>
      </div>
      <ChangePasswordModal
        open={passwordOpen}
        onClose={() => setPasswordOpen(false)}
        theme="student"
        pool="CANDIDATE"
      />
    </StudentPage>
  );
}

/** A row in "Privacy and account": the same four rows the app lists there. */
function AccountRow({
  icon: Icon,
  title,
  detail,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-3 rounded-2xl border border-[#E7E0D4] bg-white p-4 text-left ${interactiveCardClass}`}
    >
      <Icon size={20} className="text-[#5F4DB2]" />
      <span className="flex flex-1 flex-col">
        <span className="text-[15px] font-medium text-[#0A1931]">{title}</span>
        <span className="text-[12px] text-[#5F6B80]">{detail}</span>
      </span>
      <ChevronRight
        size={17}
        className="shrink-0 text-[#7B8495]"
        aria-hidden="true"
      />
    </button>
  );
}

function ProfileAction({
  icon: Icon,
  title,
  detail,
  tone,
  badge,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  tone: "violet" | "green" | "orange" | "blue" | "gold" | "slate";
  /** The plan state beside the title, as the app's Subscription row shows it. */
  badge?: { text: string; active: boolean };
  onClick?: () => void;
}) {
  const toneClass = {
    violet: "bg-[#F1EAF7] text-[#5F4DB2]",
    green: "bg-[#E6F1EA] text-[#1F6B45]",
    orange: "bg-[#FFF0E7] text-[#A65325]",
    blue: "bg-[#E8F0FA] text-[#3566B8]",
    gold: "bg-[#F7EFD6] text-[#85650F]",
    slate: "bg-[#EEF1F5] text-[#475569]",
  }[tone];
  const content = (
    <>
      <span
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${toneClass}`}
      >
        <Icon size={19} aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[14px] font-semibold text-[#0A1931]">
          {title}
        </span>
        <span className="line-clamp-2 text-[11px] leading-4 text-[#5F6B80]">
          {detail}
        </span>
      </span>
      {badge ? (
        <span
          className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase leading-4 ${
            badge.active ? "bg-[#E6F1EA] text-[#23805D]" : "bg-[#F3EFE9] text-[#5F6B80]"
          }`}
        >
          {badge.text}
        </span>
      ) : null}
      {onClick ? (
        <ChevronRight
          size={17}
          className="shrink-0 text-[#7B8495]"
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={`group flex min-h-20 items-center gap-3 rounded-2xl border border-[#E7E0D4] bg-white p-3.5 text-left ${interactiveCardClass}`}
    >
      {content}
    </button>
  ) : (
    <div className="flex min-h-20 items-center gap-3 rounded-2xl border border-[#E7E0D4] bg-white p-3.5">
      {content}
    </div>
  );
}

/**
 * `GET /candidate/profile/views`: the organisations that opened this profile
 * in the last 90 days, latest first. The organisation only - never the
 * recruiter in it, and never a count of opens, which is what the API itself
 * is limited to.
 */
function ProfileViewsCard() {
  const views = useGetStudentProfileViewsQuery({ limit: 10 });

  return (
    <StudentCard className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Building2 size={20} className="text-[#5F4DB2]" />
        <span className="flex flex-1 flex-col">
          <span className="text-[15px] font-medium text-[#0A1931]">
            Profile views
          </span>
          <span className="text-[12px] text-[#5F6B80]">
            {views.isLoading
              ? "Loading…"
              : views.isError
                ? "Could not load who viewed your profile"
                : "Organisations that opened your profile"}
          </span>
        </span>
      </div>

      {views.isLoading ? (
        <div className="flex flex-col gap-2" aria-label="Loading profile views">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} width="100%" height={14} radius={6} />
          ))}
        </div>
      ) : views.isError ? (
        <StudentErrorState
          variant="inline"
          error={views.error}
          fallback="We could not load your profile views."
          onRetry={() => void views.refetch()}
        />
      ) : views.data?.items.length ? (
        <>
          <ul className="flex flex-col divide-y divide-[#F0EBDF]">
            {views.data.items.map((view) => (
              <li
                key={`${view.employerName}-${view.lastViewedAt}`}
                className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <MonogramTile size={28} logoUrl={view.employerLogoUrl}>
                    <span className="text-[10px]">{employerMonogram(view.employerName)}</span>
                  </MonogramTile>
                  <span className="min-w-0 truncate text-[13px] font-medium text-[#0A1931]">
                    {view.employerName}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] text-[#5F6B80]">
                  {formatDateTime(view.lastViewedAt)}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] leading-4 text-[#5F6B80]">
            Last 90 days, most recent first. Which organisation looked - never
            which person, and never how many times.
          </p>
        </>
      ) : (
        <p className="text-[12px] leading-5 text-[#5F6B80]">
          No organisation has opened your profile in the last 90 days.
        </p>
      )}
    </StudentCard>
  );
}

function StatTile({
  value,
  label,
  tone = "cream",
  onClick,
}: {
  value: string;
  label: string;
  tone?: "cream" | "indigo";
  onClick?: () => void;
}) {
  const indigo = tone === "indigo";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={[
        "flex min-w-0 flex-1 flex-col justify-center gap-1 rounded-2xl border p-4 text-left sm:px-5",
        indigo
          ? "col-span-2 sm:col-span-1 gap-1 border-[#5F4DB2] bg-[#5F4DB2] text-white"
          : "border-[#E7E0D4] bg-white text-[#0A1931]",
        onClick
          ? indigo
            ? `${interactiveCardClass} hover:border-[#4A3E8F] hover:bg-[#5646A6]`
            : interactiveCardClass
          : "cursor-default",
      ].join(" ")}
    >
      {indigo && <span className="text-[18px] font-semibold leading-6">{label}</span>}
      <span className={indigo ? "text-[36px] font-semibold leading-[42px] tracking-[-0.03em]" : "text-[28px] font-bold leading-8"}>{value}{indigo && value !== "-" && <span className="ml-2 text-[16px] font-medium tracking-normal text-[#E0DBF4]">/ 1000</span>}</span>
      <span
        className={
          indigo ? "text-[12px] text-[#E0DBF4]" : "text-[12px] text-[#5F6B80]"
        }
      >
        {indigo ? value === "-" ? "Your Bharatpath Score is being prepared" : "Explore your readiness band" : label}
      </span>
    </button>
  );
}
