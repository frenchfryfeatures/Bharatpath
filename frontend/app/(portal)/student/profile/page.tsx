"use client";

import { Suspense, useCallback, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { StudentProfile } from "@/features/student/profile";

export default function StudentProfilePage() {
  const router = useRouter();

  useEffect(() => {
    // Old links can arrive on page load or while the profile is already open.
    const redirectReferralLink = () => {
      if (window.location.hash === "#profile-refer-earn") {
        router.replace("/student/profile/refer-earn");
      }
    };
    redirectReferralLink();
    window.addEventListener("hashchange", redirectReferralLink);
    return () => window.removeEventListener("hashchange", redirectReferralLink);
  }, [router]);

  return <Suspense><ProfileAtField /></Suspense>;
}

/** `?field=` opens the form at that answer, once: coming back or refreshing shows the profile. */
function ProfileAtField() {
  const router = useRouter();
  const field = useSearchParams().get("field");
  const onOpened = useCallback(() => router.replace("/student/profile", { scroll: false }), [router]);
  return <StudentProfile openAt={field} onOpened={onOpened} />;
}
