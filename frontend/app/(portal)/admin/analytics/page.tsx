import { Suspense } from "react";

import { AnalyticsPage } from "@/features/admin/analytics";

export default function AdminAnalyticsPage() {
  return (
    <Suspense>
      <AnalyticsPage />
    </Suspense>
  );
}
