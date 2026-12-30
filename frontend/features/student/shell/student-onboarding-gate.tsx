"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { AccountDestinationLoading } from "@/components/common/account-destination-loading";
import { CouldNotLoad } from "@/features/student/onboarding/components/could-not-load";
import { OPEN_BEFORE_HOME } from "@/features/student/onboarding/onboarding-step";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import { useGetOnboardingStateQuery } from "@/store/student/onboarding.api";

import { UnfinishedSignUp } from "./unfinished-sign-up";
import { useStudentLogout } from "./use-student-logout";

const SIGN_UP = "/signup/student";
/** Before Home the plans are a page of sign-up, so that nobody meets two of them. */
const MEMBERS_PLANS = "/student/subscription";
/** An older answer is asked for again before anybody is moved by it: they may have paid in another tab. */
const FRESH_MS = 3_000;

const isOpen = (pathname: string) =>
  pathname !== MEMBERS_PLANS && OPEN_BEFORE_HOME.some((page) => pathname === page || pathname.startsWith(`${page}/`));

/**
 * Around every page of the portal. The server says who may open Home. The first
 * time it does is enough: after that nothing here takes away a page, or what is
 * being typed on it.
 */
export function StudentOnboardingGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const logOut = useStudentLogout();
  const { user, isResolving, isUnreachable, retry } = useSessionIdentity();
  const student = user?.role === "STUDENT" && user.backendRole !== "NO_ACTIVE_MEMBERSHIP";
  const person = student ? user.id || user.email : null;
  const [member, setMember] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);

  const home = person !== null && member === person;
  const { data, isError, isFetching, fulfilledTimeStamp, refetch } = useGetOnboardingStateQuery(undefined, {
    skip: !person || home,
    refetchOnFocus: false,
    refetchOnReconnect: false,
  });
  const step = person && !home ? data?.next_step : undefined;
  if (step === "HOME") setMember(person);
  if (person && !answered && (data || isError)) setAnswered(true);

  const open = isOpen(pathname);
  const waiting = Boolean(step) && step !== "HOME" && !open && !isFetching && !isError;

  useEffect(() => {
    if (isUnreachable || isResolving) return;
    if (!user || user.role !== "STUDENT") router.replace("/login");
    else if (user.backendRole === "NO_ACTIVE_MEMBERSHIP") router.replace(SIGN_UP);
  }, [user, isResolving, isUnreachable, router]);

  useEffect(() => {
    if (!waiting) return;
    if (Date.now() - (fulfilledTimeStamp ?? 0) < FRESH_MS) router.replace(SIGN_UP);
    else void refetch();
  }, [waiting, fulfilledTimeStamp, refetch, router]);

  // Help and the other open pages do not need an answer, only one try at the right menu.
  if (home || step === "HOME" || (person && open && answered)) {
    return <UnfinishedSignUp value={step && step !== "HOME" ? step : null}>{children}</UnfinishedSignUp>;
  }
  // Nothing has been drawn here yet, so there is nothing to lose.
  const unanswered = isUnreachable || (person !== null && isError && !open);
  if (unanswered) {
    return <CouldNotLoad onRetry={() => (isUnreachable ? retry() : void refetch())} onLogOut={() => void logOut()} />;
  }
  return <AccountDestinationLoading />;
}
