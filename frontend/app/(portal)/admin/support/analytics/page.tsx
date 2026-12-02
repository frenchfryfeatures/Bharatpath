import { Suspense } from "react";

import { SupportAnalyticsPage } from "@/features/admin/analytics";

export default function Page() {
  return (
    <Suspense>
      <SupportAnalyticsPage />
    </Suspense>
  );
}
