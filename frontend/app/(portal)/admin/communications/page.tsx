import { Suspense } from "react";
import Communications from "@/features/admin/communications";
export default function Page() {
  return (
    <Suspense fallback={<p>Loading communications…</p>}>
      <Communications />
    </Suspense>
  );
}
