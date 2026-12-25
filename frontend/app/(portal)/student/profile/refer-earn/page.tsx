import { BackLink } from "@/components/common/back-link";
import { ReferEarn } from "@/features/student/profile/refer-earn";
import { StudentPage } from "@/features/student/shell";

export default function ReferEarnPage() {
  return (
    <StudentPage>
      <BackLink href="/student/profile#profile-reports" tone="student" className="mb-3">
        Back to profile
      </BackLink>
      <ReferEarn />
    </StudentPage>
  );
}
