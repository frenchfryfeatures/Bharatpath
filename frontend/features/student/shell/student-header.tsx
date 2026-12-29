"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Gift, Menu } from "lucide-react";

import { useGetStudentProfileQuery } from "@/store/student";
import { Avatar } from "@/components/ui";
import { useGetProfileImageQuery } from "@/store/api/profile-image-api";
import { NotificationCenter } from "@/features/notifications";

import { StudentStreak } from "./student-streak";
import { useUnfinishedSignUp } from "./unfinished-sign-up";

/*
 * ==========================================================================
 * STUDENT HEADER
 *
 * The full-width top bar, following the project header convention (title +
 * subtitle on the left, actions on the right). Carries the two sidebar toggles:
 * a hamburger that opens the mobile drawer, and a collapse button on desktop.
 * ==========================================================================
 */

interface Section {
  title: string;
  subtitle: string;
}

function sectionFor(pathname: string): Section {
  if (pathname === "/student") {
    return { title: "Home", subtitle: "Your job search at a glance" };
  }
  if (pathname.startsWith("/student/recommended-jobs/similar-to-applied")) {
    return { title: "Similar jobs", subtitle: "Based on your recent applications" };
  }
  if (pathname.startsWith("/student/recommended-jobs/matching-profile")) {
    return { title: "Jobs for you", subtitle: "Based on your career profile" };
  }
  if (pathname.startsWith("/student/jobs")) {
    return { title: "Jobs", subtitle: "Roles matched to your Bharatpath Score" };
  }
  if (pathname.startsWith("/student/notifications")) {
    return { title: "Notifications", subtitle: "Updates about your account and activity" };
  }
  if (pathname.startsWith("/student/invites")) {
    return { title: "Invites", subtitle: "Job invitations from employers" };
  }
  if (pathname.startsWith("/student/ai-interviews/")) {
    return { title: "AI Interviews", subtitle: "Interviews with employers you applied to" };
  }
  if (pathname === "/student/ai-interviews" || pathname.startsWith("/student/board")) {
    return { title: "Board", subtitle: "Where your applications stand" };
  }
  if (pathname.startsWith("/student/score")) {
    return { title: "Your Bharatpath Score", subtitle: "How your resume reads to employers" };
  }
  if (pathname.startsWith("/student/rewards")) {
    return { title: "Rewards", subtitle: "Your referral points" };
  }
  if (pathname.startsWith("/student/streak")) {
    return { title: "Daily streak", subtitle: "Your consistency and engagement points" };
  }
  if (pathname.startsWith("/student/profile/saved-jobs")) {
    return { title: "Saved jobs", subtitle: "Jobs you bookmarked" };
  }
  if (pathname.startsWith("/student/profile/privacy-policy")) {
    return { title: "Privacy policy", subtitle: "How your information is used" };
  }
  if (pathname.startsWith("/student/profile/refer-earn")) {
    return { title: "Refer & Earn", subtitle: "Invites and referral points" };
  }
  if (pathname.startsWith("/student/profile/resume")) {
    return { title: "Resume details", subtitle: "Review and update your resume information" };
  }
  if (pathname.startsWith("/student/profile")) {
    return { title: "Profile", subtitle: "Your account and privacy" };
  }
  if (pathname.startsWith("/student/privacy")) {
    return { title: "Profile visibility", subtitle: "How your profile is shared" };
  }
  if (pathname.startsWith("/student/college")) {
    return { title: "My college", subtitle: "Your college link and invitations" };
  }
  if (pathname.startsWith("/student/courses")) {
    return { title: "Courses", subtitle: "Learn at your own pace" };
  }
  if (pathname.startsWith("/student/subscription")) {
    return { title: "Subscription", subtitle: "Manage your plan and billing" };
  }
  if (pathname.startsWith("/student/support")) {
    return { title: "Support", subtitle: "Write to the BharatPath team" };
  }
  if (pathname.startsWith("/student/interview")) {
    return { title: "Mock interview", subtitle: "Practise before it counts" };
  }
  return { title: "BharatPath", subtitle: "" };
}

export function StudentHeader({
  onOpenDrawer,
}: {
  onOpenDrawer: () => void;
}) {
  const pathname = usePathname();
  const unfinished = useUnfinishedSignUp() !== null;
  const { data: profile } = useGetStudentProfileQuery(undefined, { skip: unfinished });
  const { data: photo } = useGetProfileImageQuery("photo", {
    skip: unfinished,
    pollingInterval: 10 * 60 * 1000,
    skipPollingIfUnfocused: true,
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
  });
  const { title, subtitle } = sectionFor(pathname);

  return (
    <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-[#E7E0D4] bg-white px-4 py-2.5">
      {/* Mobile: open drawer */}
      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label="Open menu"
        className="grid h-9 w-9 place-items-center rounded-lg text-[#0A1931] transition-colors hover:bg-[#F7F4EC] md:hidden"
      >
        <Menu size={20} />
      </button>

      {/* Title */}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h1 className="truncate text-[18px] font-semibold leading-[23px] tracking-[-0.01em] text-[#0A1931]">
          {title}
        </h1>
        {subtitle ? (
          <span className="truncate text-[12px] leading-[17px] text-[#5F6B80]">
            {subtitle}
          </span>
        ) : null}
      </div>

      {/* Actions: every one of them opens a page that is closed until sign-up is done. */}
      {!unfinished && <>
      <StudentStreak />

      <Link href="/student/rewards" aria-label="Rewards"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#5F4DB2] hover:bg-[#F1EAF7]">
        <Gift size={20} />
      </Link>
      <NotificationCenter />

      <Link
        href="/student/profile"
        aria-label="Your profile"
        className="grid h-9 w-9 place-items-center rounded-full bg-[#5F4DB2] text-[12px] font-bold text-white transition-all hover:bg-[#4A3E8F] hover:ring-2 hover:ring-[#C9BEEB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/40"
      >
        <Avatar
          name={profile?.fullName ?? "Student"}
          src={photo?.url}
          className="!rounded-full !bg-[#5F4DB2] !text-white"
        />
      </Link>
      </>}
    </header>
  );
}
