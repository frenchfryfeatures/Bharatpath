import { Suspense } from "react";

import { CoursesAnalyticsPage } from "@/features/admin/analytics";

export default function Page() {
  return (
    <Suspense>
      <CoursesAnalyticsPage />
    </Suspense>
  );
}
