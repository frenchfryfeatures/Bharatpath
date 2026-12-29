import { Suspense } from "react";
import { AdminDashboard } from "@/features/admin/dashboard";

export default function DashboardPage() {
  return (
    <Suspense>
      <AdminDashboard />
    </Suspense>
  );
}