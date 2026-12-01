import { redirect } from "next/navigation";

// Moved into Lists & options (2026-11-30); kept so old links still work.
export default function Page() {
  redirect("/admin/lists?tab=job-roles");
}
