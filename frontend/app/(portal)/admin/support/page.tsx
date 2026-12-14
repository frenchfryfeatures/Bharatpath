import { Suspense } from "react";

import { AdminSupportPage } from "@/features/admin/support/admin-support-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <AdminSupportPage />
    </Suspense>
  );
}
