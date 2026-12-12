import { ExternalJobDetail } from "@/features/jobs/external-jobs";
import { StudentPage } from "@/features/student/shell/student-page";

export default async function StudentExternalJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <StudentPage>
      <ExternalJobDetail id={id} surface="student_web" back="/student/jobs" />
    </StudentPage>
  );
}
