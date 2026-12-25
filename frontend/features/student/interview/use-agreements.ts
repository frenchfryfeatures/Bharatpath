import { getApiErrorCode, isMissingRoute } from "@/lib/api/error-message";
import { useAcceptInterviewAgreementMutation, type InterviewAgreement } from "@/store/student/learning.api";

/**
 * Saves a box the student ticked and went ahead with, so it is not shown again
 * (2026-12-24). The server keeps the time; nothing on screen says so. It throws
 * when it could not be saved.
 *
 * A page older than the server's wording cannot save it. It goes on, and asks
 * again next time. The recording terms are the server's own words, so for those
 * a change means reading them again. A server from before this keeps no ticks:
 * the interview goes on, and asks again next time.
 */
export function useAgree() {
  const [accept, saving] = useAcceptInterviewAgreementMutation();
  const agree = async (kind: InterviewAgreement, version: string) => {
    try {
      await accept({ kind, version }).unwrap();
    } catch (cause) {
      if (isMissingRoute(cause)) return;
      if (kind === "VIDEO_RECORDING" || getApiErrorCode(cause) !== "interview_agreement_changed") throw cause;
    }
  };
  return [agree, saving.isLoading] as const;
}
