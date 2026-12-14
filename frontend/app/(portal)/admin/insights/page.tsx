import { redirect } from "next/navigation";

// Moved into Settings (2026-11-30); kept so old links still work.
export default function Page() {
  redirect("/admin/settings?tab=insights");
}
