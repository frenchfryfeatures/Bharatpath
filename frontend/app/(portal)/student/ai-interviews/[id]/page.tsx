import { AiInterviewPage } from "@/features/student/ai-interviews/interview-page";

export default async function StudentAiInterviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AiInterviewPage id={id} />;
}
