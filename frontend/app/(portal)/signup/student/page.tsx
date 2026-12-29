import { Suspense } from "react";
import type { Metadata } from "next";

import { AccountDestinationLoading } from "@/components/common/account-destination-loading";
import { StudentSignup } from "@/features/student/onboarding";

export const metadata: Metadata = {
  title: "Sign up",
  description: "Create your account, add your resume, check your details, and get your Bharatpath Score with a candidate plan or a college seat.",
};

export default function StudentSignupPage() {
  return (
    <Suspense fallback={<AccountDestinationLoading />}>
      <StudentSignup />
    </Suspense>
  );
}
