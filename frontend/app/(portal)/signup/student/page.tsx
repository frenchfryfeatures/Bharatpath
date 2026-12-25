import type { Metadata } from "next";

import { StudentSignup } from "@/features/student/onboarding";

export const metadata: Metadata = {
  title: "Sign up",
  description: "Create a free account, build or upload your resume, and find out how strong it is with a candidate plan.",
};

export default function StudentSignupPage() {
  return <StudentSignup />;
}
