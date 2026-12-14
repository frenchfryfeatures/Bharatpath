import { redirect } from "next/navigation";

// The Activity log page was removed (2026-11-30); old links land on the dashboard.
export default function Page() {
  redirect("/admin/dashboard");
}
