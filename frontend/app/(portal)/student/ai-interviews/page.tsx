import { InterviewBoard } from "@/features/student/board/board-tabs";
import { MyAiInterviews } from "@/features/student/ai-interviews/my-interviews";

export default function StudentAiInterviewsPage() {
  return (
    <InterviewBoard>
      <MyAiInterviews />
    </InterviewBoard>
  );
}
