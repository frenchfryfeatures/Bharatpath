"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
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

  return <StudentProfile />;
}
