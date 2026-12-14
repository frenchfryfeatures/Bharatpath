import { Suspense } from "react";

import { UsersAnalyticsPage } from "@/features/admin/analytics";

export default function Page() {
  return (
    <Suspense>
      <UsersAnalyticsPage />
    </Suspense>
  );
}
