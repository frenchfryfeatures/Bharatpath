import { Suspense } from "react";

import { SettingsPage } from "@/features/admin";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SettingsPage />
    </Suspense>
  );
}
