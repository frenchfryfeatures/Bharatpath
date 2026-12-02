import { Suspense } from "react";

import { DisputesAnalyticsPage } from "@/features/admin/analytics";

export default function Page() {
  return (
    <Suspense>
      <DisputesAnalyticsPage />
    </Suspense>
  );
}
