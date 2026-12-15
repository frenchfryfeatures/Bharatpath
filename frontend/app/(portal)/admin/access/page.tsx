import { Suspense } from "react";

import { AccessPage } from "@/features/admin/access/access-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <AccessPage />
    </Suspense>
  );
}
