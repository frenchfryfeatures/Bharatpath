import { Suspense } from "react";

import { CourseWorkspace } from "@/features/admin/courses";

export default function AdminCoursePage() {
  return (
    // The open tab is read from the address (`?tab=`).
    <Suspense>
      <CourseWorkspace />
    </Suspense>
  );
}
