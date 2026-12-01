import { Suspense } from "react";

import { ListsPage } from "@/features/admin/lists/lists-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ListsPage />
    </Suspense>
  );
}
