import { InterviewEntry } from "@/features/student/interview/interview-entry";
import { VideoSetup } from "@/features/student/interview/video-setup";

export default function VideoInterviewSetupPage() {
  return <InterviewEntry target="video"><VideoSetup /></InterviewEntry>;
}
