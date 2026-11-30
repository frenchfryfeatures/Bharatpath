import { Suspense } from "react";

import { StudentSupportPage } from "@/features/student/support/support-page";

export default function StudentSupportRoute() {
  return (
    <Suspense fallback={null}>
      <StudentSupportPage />
    </Suspense>
  );
}
