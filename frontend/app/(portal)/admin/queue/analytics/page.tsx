import { Suspense } from "react";

import { QueueAnalyticsPage } from "@/features/admin/analytics";

export default function Page() {
  return (
    <Suspense>
      <QueueAnalyticsPage />
    </Suspense>
  );
}
