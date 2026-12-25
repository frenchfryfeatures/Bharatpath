/** Asked before an interview in progress is left, audio or video. */
import { LogOut } from "lucide-react";

import { ConfirmModal } from "@/components/ui";
import type { InterviewInProgress } from "./use-interview-recording";

export function LeaveInterviewDialog({ interview }: {
  interview: Pick<InterviewInProgress, "recording" | "clip" | "busy" | "leaving">;
}) {
  const { recording, clip, busy, leaving } = interview;
  const inHand = recording || clip !== null || busy;
  return (
    <ConfirmModal
      open={leaving.asked}
      variant="student"
      icon={<LogOut size={19} />}
      title="Leave this interview?"
      description={inHand
        ? "The answer you have not saved will be lost. Your saved answers are safe, and you can come back to finish."
        : "Your saved answers are safe, and you can come back to finish."}
      confirmLabel="Leave"
      cancelLabel="Stay"
      onConfirm={leaving.go}
      onClose={leaving.stay}
    />
  );
}
