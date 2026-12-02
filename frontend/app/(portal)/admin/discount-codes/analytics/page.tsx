import { Suspense } from "react";

import { DiscountsAnalyticsPage } from "@/features/admin/analytics";

export default function Page() {
  return (
    <Suspense>
      <DiscountsAnalyticsPage />
    </Suspense>
  );
}
