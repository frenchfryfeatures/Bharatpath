import { Suspense } from "react";

import { OrganisationsAnalyticsPage } from "@/features/admin/analytics";

export default function Page() {
  return (
    <Suspense>
      <OrganisationsAnalyticsPage />
    </Suspense>
  );
}
